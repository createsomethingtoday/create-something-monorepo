<script lang="ts">
	import ImageUploader from './ImageUploader.svelte';
	import { setThumbnailUrlAtIndex } from '$lib/utils/uploader-interactions';
	import { THUMBNAIL_MAKER_TEXT } from '$lib/utils/thumbnail-maker-text';

	interface Props {
		value?: string[];
		onchange?: (urls: string[]) => void;
		maxImages?: number;
		disabled?: boolean;
		/** The images come from the thumbnail options only: show them, with no upload and no remove. */
		optionsOnly?: boolean;
	}

	let { value = [], onchange, maxImages = 1, disabled = false, optionsOnly = false }: Props = $props();

	function handleImageChange(index: number, url: string | null) {
		if (url === null) {
			// Delete - remove from array
			const newUrls = value.filter((_, i) => i !== index);
			onchange?.(newUrls);
		} else {
			// Add/Update — compacted so a write past the end never leaves holes
			// that JSON.stringify would serialize as null.
			onchange?.(setThumbnailUrlAtIndex(value, index, url));
		}
	}
</script>

<div class="secondary-uploader">
	<p class="uploader-label">
		{optionsOnly ? THUMBNAIL_MAKER_TEXT.hoverLabel : 'Secondary Thumbnail Image (Optional)'}
	</p>
	<p class="description">
		{#if optionsOnly}
			{THUMBNAIL_MAKER_TEXT.hoverDescription}
		{:else}
			{maxImages === 1 ? 'Add a promotional image' : `Add up to ${maxImages} promotional images`}. WebP only, exactly 750x995, under 300KB.
		{/if}
	</p>

	<div class="thumbnail-grid">
		{#each Array(maxImages) as _, index}
			<div class="thumbnail-slot">
				<ImageUploader
					value={value[index] || null}
					onchange={(url) => handleImageChange(index, url)}
					uploadType="thumbnail"
					label="Thumbnail {index + 1}"
					description="WebP only, exactly 750x995, under 300KB."
					{disabled}
					readOnly={optionsOnly}
					readOnlyEmptyText={THUMBNAIL_MAKER_TEXT.optionsOnlyEmpty}
				/>
			</div>
		{/each}
	</div>
</div>

<style>
	.secondary-uploader {
		display: flex;
		flex-direction: column;
		gap: var(--space-md);
	}

	.uploader-label {
		font-size: var(--text-body-sm);
		font-weight: var(--font-medium);
		color: var(--color-fg-primary);
		display: flex;
		align-items: center;
		gap: var(--space-xs);
	}

	.description {
		font-size: var(--text-caption);
		color: var(--color-fg-secondary);
		margin: 0;
	}

	.thumbnail-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: var(--space-md);
	}

	@media (max-width: 640px) {
		.thumbnail-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
