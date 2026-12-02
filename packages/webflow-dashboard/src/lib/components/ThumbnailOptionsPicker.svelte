<script lang="ts">
	/**
	 * "Make options from my published site" on the listing edit form.
	 *
	 * Shows nothing unless the setting is on. The creator starts a run, sees the
	 * options with their checks and warnings, picks one main and one hover image,
	 * and only then the two files go through the normal thumbnail upload. The
	 * listing changes when the creator saves the form, as with a manual upload.
	 */
	import { onMount } from 'svelte';
	import { Button } from './ui';
	import { Loader2 } from 'lucide-svelte';
	import {
		OPTION_LABELS,
		THUMBNAIL_MAKER_TEXT,
		thumbnailErrorText,
		thumbnailWarningText
	} from '$lib/utils/thumbnail-maker-text';
	import {
		startThumbnailRun,
		thumbnailMakerEnabled,
		thumbnailOptionFileUrl,
		uploadThumbnailOption,
		waitForThumbnailRun,
		type ThumbnailJobFile,
		type ThumbnailJobView
	} from '$lib/utils/thumbnail-maker-client';

	interface Props {
		assetId: string;
		disabled?: boolean;
		onuse?: (images: { mainUrl: string; hoverUrl: string }) => void;
	}

	let { assetId, disabled = false, onuse }: Props = $props();

	let enabled = $state(false);
	let phase = $state<'idle' | 'working' | 'ready' | 'adding' | 'added'>('idle');
	let job = $state<ThumbnailJobView | null>(null);
	let message = $state<string | null>(null);
	let mainName = $state<string | null>(null);
	let hoverName = $state<string | null>(null);

	const files = $derived(job?.result?.files ?? []);
	const mains = $derived(files.filter((file) => file.kind === 'main' && file.check.ok));
	const hovers = $derived(files.filter((file) => file.kind === 'hover' && file.check.ok));

	onMount(async () => {
		enabled = await thumbnailMakerEnabled(assetId);
	});

	async function make() {
		message = null;
		job = null;
		mainName = null;
		hoverName = null;
		phase = 'working';
		const started = await startThumbnailRun(assetId);
		if (!('job' in started)) {
			message = thumbnailErrorText(started.code, started.retryAfterSeconds);
			phase = 'idle';
			return;
		}
		const finished = await waitForThumbnailRun(assetId, started.job.jobId);
		if (!('job' in finished)) {
			message = thumbnailErrorText(finished.code, finished.retryAfterSeconds);
			phase = 'idle';
			return;
		}
		job = finished.job;
		phase = 'ready';
	}

	async function use() {
		const main = mains.find((file) => file.name === mainName);
		const hover = hovers.find((file) => file.name === hoverName);
		if (!job || !main || !hover) {
			message = THUMBNAIL_MAKER_TEXT.choose;
			return;
		}
		message = null;
		phase = 'adding';
		try {
			const mainUrl = await uploadThumbnailOption(assetId, job.jobId, main);
			const hoverUrl = await uploadThumbnailOption(assetId, job.jobId, hover);
			onuse?.({ mainUrl, hoverUrl });
			phase = 'added';
		} catch {
			message = THUMBNAIL_MAKER_TEXT.uploadFailed;
			phase = 'ready';
		}
	}

	const src = (file: ThumbnailJobFile) => (job ? thumbnailOptionFileUrl(assetId, job.jobId, file.name) : '');
</script>

{#if enabled}
	<div class="thumbnail-maker" data-testid="thumbnail-maker">
		<p class="hint">{THUMBNAIL_MAKER_TEXT.help}</p>
		<Button type="button" variant="outline" onclick={make} disabled={disabled || phase === 'working' || phase === 'adding'}>
			{#if phase === 'working'}
				<Loader2 size={16} class="spin" />
			{/if}
			{job ? THUMBNAIL_MAKER_TEXT.buttonAgain : THUMBNAIL_MAKER_TEXT.button}
		</Button>

		{#if phase === 'working'}
			<p class="hint" role="status">{THUMBNAIL_MAKER_TEXT.working}</p>
		{/if}
		{#if message}
			<p class="hint error" role="alert">{message}</p>
		{/if}

		{#if job && (phase === 'ready' || phase === 'adding' || phase === 'added')}
			{#each [{ title: THUMBNAIL_MAKER_TEXT.pickMain, list: mains, group: 'main' }, { title: THUMBNAIL_MAKER_TEXT.pickHover, list: hovers, group: 'hover' }] as section (section.group)}
				<fieldset class="options">
					<legend>{section.title}</legend>
					<div class="grid">
						{#each section.list as file (file.name)}
							<label class="option">
								<input
									type="radio"
									name={`thumbnail-option-${section.group}`}
									value={file.name}
									checked={(section.group === 'main' ? mainName : hoverName) === file.name}
									onchange={() => (section.group === 'main' ? (mainName = file.name) : (hoverName = file.name))}
									disabled={phase === 'adding'}
								/>
								<img src={src(file)} alt={`${OPTION_LABELS[file.option] ?? file.option}, ${file.kind} image`} width="750" height="995" loading="lazy" />
								<span class="name">{OPTION_LABELS[file.option] ?? file.option}</span>
								<span class="check">WebP, {file.check.width} x {file.check.height}, {Math.ceil(file.check.bytes / 1024)} KB</span>
								{#each file.warnings as warning (warning.code)}
									<span class="warning">{thumbnailWarningText(warning)}</span>
								{/each}
							</label>
						{/each}
					</div>
				</fieldset>
			{/each}
			{#if phase === 'added'}
				<p class="hint success" role="status">{THUMBNAIL_MAKER_TEXT.used}</p>
			{:else}
				<Button type="button" onclick={use} disabled={disabled || phase === 'adding' || !mainName || !hoverName}>
					{phase === 'adding' ? THUMBNAIL_MAKER_TEXT.using : THUMBNAIL_MAKER_TEXT.use}
				</Button>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.thumbnail-maker {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-sm);
		padding: var(--space-md);
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-lg);
		background: var(--color-bg-surface);
	}
	.hint {
		margin: 0;
		font-size: var(--text-body-sm);
		color: var(--color-fg-secondary);
	}
	.hint.error {
		color: var(--color-error, #cf222e);
	}
	.hint.success {
		color: var(--color-success, #1a7f37);
	}
	.options {
		width: 100%;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.options legend {
		font-size: var(--text-body-sm);
		font-weight: var(--font-medium);
		color: var(--color-fg-primary);
		margin-bottom: var(--space-xs);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: var(--space-sm);
	}
	.option {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: var(--text-caption);
		color: var(--color-fg-secondary);
		cursor: pointer;
	}
	.option img {
		width: 100%;
		height: auto;
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-md);
	}
	.option input:checked + img {
		outline: 2px solid var(--color-fg-primary);
		outline-offset: 1px;
	}
	.option .name {
		color: var(--color-fg-primary);
		font-weight: var(--font-medium);
	}
	.option .warning {
		color: var(--color-warning, #9a6700);
	}
	:global(.thumbnail-maker .spin) {
		animation: thumbnail-maker-spin 1s linear infinite;
	}
	@keyframes thumbnail-maker-spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
