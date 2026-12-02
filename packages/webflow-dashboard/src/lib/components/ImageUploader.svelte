<script lang="ts">
	import { Button } from './ui';
	import { toast } from '$lib/stores/toast';
	import {
		validateWebP,
		validateFileSize,
		validateMimeType,
		validateAspectRatio,
		getImageDimensions,
		getThumbnailUploadError
	} from '$lib/utils/upload-validation';
	import { Upload, Loader2 } from 'lucide-svelte';
	import { trackEvent } from '$lib/utils/analytics';
	import { isSingleUploadInteractive } from '$lib/utils/uploader-interactions';

	interface Props {
		value?: string | null;
		onchange?: (url: string | null) => void;
		accept?: string;
		maxSize?: number;
		aspectRatio?: { width: number; height: number } | null;
		label?: string;
		description?: string;
		disabled?: boolean;
		/** Upload type for thumbnail validation */
		uploadType?: 'image' | 'thumbnail';
		/** Which template thumbnail this is, for the thumbnail image check */
		thumbnailRole?: 'main' | 'hover';
	}

	let {
		value = null,
		onchange,
		accept = 'image/webp',
		maxSize = 10 * 1024 * 1024,
		aspectRatio = null,
		label = 'Image',
		description = 'Only WebP images are accepted',
		disabled = false,
		uploadType = 'image',
		thumbnailRole = 'main'
	}: Props = $props();

	let isDragOver = $state(false);
	let isUploading = $state(false);
	let error = $state<string | null>(null);
	// Notes of the thumbnail image check. They never stop an upload.
	let checkWarnings = $state<string[]>([]);
	let checkRun = 0;
	let uploadProgress = $state(0);
	let fileInput: HTMLInputElement | undefined = $state();
	const isInteractive = $derived(isSingleUploadInteractive({ disabled, isUploading }));

	/**
	 * Validate file on the client side before uploading.
	 * Returns null if valid, or an error message if invalid.
	 */
	async function validateFile(file: File): Promise<string | null> {
		// A template thumbnail (main and hover) has the submission form's
		// limits: WebP only, exactly 750x995, max 300 KB.
		if (uploadType === 'thumbnail') {
			try {
				return getThumbnailUploadError(file, await file.arrayBuffer());
			} catch {
				return 'Failed to read file';
			}
		}

		// Validate file type
		if (!validateMimeType(file.type)) {
			return `Invalid file type. Only WebP images are accepted`;
		}

		// Validate file size
		if (!validateFileSize(file.size, maxSize)) {
			return `File too large. Maximum size is ${Math.round(maxSize / 1024 / 1024)}MB`;
		}

		// Deep WebP validation - check magic bytes
		try {
			const buffer = await file.arrayBuffer();
			if (!validateWebP(buffer)) {
				return 'Invalid WebP file format. The file does not contain valid WebP data.';
			}
		} catch {
			return 'Failed to read file';
		}

		// Get image dimensions for aspect ratio validation
		const dimensions = await getImageDimensions(file);
		if (!dimensions) {
			return 'Failed to read image dimensions';
		}

		if (aspectRatio) {
			if (!validateAspectRatio(dimensions.width, dimensions.height, aspectRatio.width, aspectRatio.height)) {
				return `Invalid aspect ratio. Expected ${aspectRatio.width}:${aspectRatio.height}`;
			}
		}

		return null;
	}

	/**
	 * Asks the thumbnail image check for notes on the file that was just uploaded.
	 * It runs after the upload and never blocks: on any problem there is no note.
	 * Only the newest upload of this field may set the notes.
	 */
	async function requestCheckWarnings(file: File) {
		const run = ++checkRun;
		try {
			const formData = new FormData();
			formData.append('file', file);
			formData.append('thumbnailRole', thumbnailRole);
			const response = await fetch('/api/upload/thumbnail-check', { method: 'POST', body: formData });
			const data = (await response.json().catch(() => ({}))) as {
				warnings?: { message?: unknown }[];
			};
			const messages = Array.isArray(data.warnings)
				? data.warnings.flatMap((w) => (typeof w?.message === 'string' ? [w.message] : []))
				: [];
			if (run === checkRun) checkWarnings = messages;
		} catch {
			// No note.
		}
	}

	async function uploadFile(file: File) {
		error = null;
		checkWarnings = [];
		checkRun += 1;

		// Track upload attempt - security paper trail
		trackEvent('image_upload_attempted', {
			image_type: uploadType,
			file_type: file.type,
			file_size_kb: Math.round(file.size / 1024)
		});

		// Client-side validation
		const validationError = await validateFile(file);
		if (validationError) {
			error = validationError;
			toast.error(validationError);

			// Track validation failure - security paper trail
			trackEvent('image_validation_failed', {
				image_type: uploadType,
				failure_reason: validationError
			});
			return;
		}

		isUploading = true;
		uploadProgress = 0;

		let progressInterval: ReturnType<typeof setInterval> | undefined;

		try {
			// Get dimensions for server-side validation
			const dimensions = await getImageDimensions(file);

			const formData = new FormData();
			formData.append('file', file);
			formData.append('type', uploadType);

			// Include dimensions for thumbnail validation on server
			if (dimensions) {
				formData.append('width', dimensions.width.toString());
				formData.append('height', dimensions.height.toString());
			}

			// Simulate progress for better UX (actual progress tracking would require XHR)
			progressInterval = setInterval(() => {
				if (uploadProgress < 90) {
					uploadProgress += 10;
				}
			}, 100);

			const response = await fetch('/api/upload', {
				method: 'POST',
				body: formData
			});

			if (!response.ok) {
				const errorData = (await response.json().catch(() => ({}))) as { message?: string };
				throw new Error(errorData.message || 'Upload failed');
			}

			const data = (await response.json()) as { url: string; key: string; size: number };
			uploadProgress = 100;
			onchange?.(data.url);
			// The upload is done. The image check runs after it and never delays it.
			if (uploadType === 'thumbnail') {
				void requestCheckWarnings(file);
			}

			// Track successful upload - security paper trail
			trackEvent('image_upload_success', {
				image_type: uploadType,
				file_size_kb: Math.round(file.size / 1024)
			});

			toast.success('Image uploaded successfully');
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Upload failed';
			error = message;
			toast.error(message);

			// Track upload failure - security paper trail
			trackEvent('image_upload_failed', {
				image_type: uploadType,
				error_message: message
			});
		} finally {
			// Always stop the progress simulation, including when fetch rejects
			// (offline/abort/network) and control jumps straight to catch.
			if (progressInterval !== undefined) {
				clearInterval(progressInterval);
			}
			isUploading = false;
			uploadProgress = 0;
		}
	}

	function handleFileSelect(event: Event) {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		if (file && isInteractive) {
			uploadFile(file);
		}
		// Reset input so same file can be selected again
		input.value = '';
	}

	function handleDragOver(event: DragEvent) {
		event.preventDefault();
		if (isInteractive) {
			isDragOver = true;
		}
	}

	function handleDragLeave() {
		isDragOver = false;
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		isDragOver = false;

		if (!isInteractive) return;

		const file = event.dataTransfer?.files[0];
		if (file) {
			uploadFile(file);
		}
	}

	function handleRemove() {
		onchange?.(null);
		error = null;
		checkWarnings = [];
		checkRun += 1;
		toast.info('Image removed');
	}

	function handleClick() {
		if (isInteractive) {
			fileInput?.click();
		}
	}
</script>

<div class="image-uploader">
	<p class="uploader-label">{label}</p>

	{#if value}
		<div class="preview-container">
			<img src={value} alt="Uploaded preview" class="preview-image" loading="lazy" decoding="async" />
			<div class="preview-actions">
				<Button type="button" variant="ghost" size="sm" onclick={handleRemove} {disabled}>Remove</Button>
			</div>
		</div>
	{:else}
		<input
			bind:this={fileInput}
			type="file"
			{accept}
			onchange={handleFileSelect}
			{disabled}
			class="file-input"
		/>
		<button
			type="button"
			class="dropzone"
			class:drag-over={isDragOver}
			class:disabled={!isInteractive}
			class:uploading={isUploading}
			ondragover={handleDragOver}
			ondragleave={handleDragLeave}
			ondrop={handleDrop}
			onclick={handleClick}
			aria-disabled={!isInteractive}
		>
		{#if isUploading}
			<div class="upload-progress">
				<div class="progress-bar-container">
					<div class="progress-bar" style="width: {uploadProgress}%"></div>
				</div>
				<div class="progress-text">
					<Loader2 class="spinner" size={20} />
					<span>Uploading... {uploadProgress}%</span>
				</div>
			</div>
		{:else}
			<Upload class="upload-icon" size={32} />
			<p class="dropzone-text">
				{isDragOver ? 'Drop image here' : 'Drag & drop or click to upload'}
			</p>
			<p class="dropzone-hint">{description}</p>
		{/if}
		</button>
	{/if}

	{#if error}
		<p class="error-message">{error}</p>
	{/if}

	{#each checkWarnings as warning}
		<p class="check-warning" role="status">{warning}</p>
	{/each}
</div>

<style>
	.image-uploader {
		display: flex;
		flex-direction: column;
		gap: var(--space-sm);
	}

	.uploader-label {
		font-size: var(--text-body-sm);
		font-weight: var(--font-medium);
		color: var(--color-fg-primary);
	}

	.dropzone {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		width: 100%;
		padding: var(--space-lg);
		border: 2px dashed var(--color-border-default);
		border-radius: var(--radius-lg);
		background: var(--color-bg-surface);
		color: inherit;
		cursor: pointer;
		font: inherit;
		text-align: center;
		transition: all var(--duration-micro) var(--ease-standard);
	}

	.dropzone:hover:not(.disabled):not(.uploading) {
		border-color: var(--color-border-emphasis);
		background: var(--color-hover);
	}

	.dropzone.drag-over {
		border-color: var(--color-border-strong);
		background: var(--color-active);
	}

	.dropzone.disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.dropzone:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.dropzone.uploading {
		cursor: wait;
	}

	.file-input {
		display: none;
	}

	:global(.upload-icon) {
		color: var(--color-fg-muted);
		margin-bottom: var(--space-sm);
	}

	.dropzone-text {
		font-size: var(--text-body-sm);
		font-weight: var(--font-medium);
		color: var(--color-fg-secondary);
		margin: 0;
	}

	.dropzone-hint {
		font-size: var(--text-caption);
		color: var(--color-fg-muted);
		margin: var(--space-xs) 0 0;
	}

	.upload-progress {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-sm);
		width: 100%;
		padding: 0 var(--space-md);
	}

	.progress-bar-container {
		width: 100%;
		height: 4px;
		background: var(--color-border-default);
		border-radius: var(--radius-full);
		overflow: hidden;
	}

	.progress-bar {
		height: 100%;
		background: var(--color-fg-primary);
		border-radius: var(--radius-full);
		transition: width var(--duration-micro) var(--ease-standard);
	}

	.progress-text {
		display: flex;
		align-items: center;
		gap: var(--space-sm);
		color: var(--color-fg-secondary);
		font-size: var(--text-body-sm);
	}

	:global(.spinner) {
		width: 20px;
		height: 20px;
		animation: spin 1s linear infinite;
	}

	@keyframes spin {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}

	.preview-container {
		display: flex;
		align-items: center;
		gap: var(--space-md);
		padding: var(--space-sm);
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-lg);
		background: var(--color-bg-surface);
	}

	.preview-image {
		width: 64px;
		height: 64px;
		object-fit: cover;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border-default);
	}

	.preview-actions {
		margin-left: auto;
	}

	.error-message {
		font-size: var(--text-body-sm);
		color: var(--color-error-ink);
		margin: 0;
	}

	.check-warning {
		font-size: var(--text-body-sm);
		color: var(--color-warning-ink);
		margin: 0;
	}
</style>
