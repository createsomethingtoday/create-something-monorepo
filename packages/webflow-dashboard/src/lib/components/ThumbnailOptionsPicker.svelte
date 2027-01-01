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
		THUMBNAIL_AUTO_QUIET_CODES,
		autoStartThumbnailRun,
		startThumbnailRun,
		thumbnailMakerSettings,
		thumbnailOptionFileUrl,
		uploadThumbnailOption,
		waitForThumbnailRun,
		type ThumbnailJobFile,
		type ThumbnailJobView
	} from '$lib/utils/thumbnail-maker-client';
	import type { ThumbnailMakerSetting } from '$lib/utils/uploader-interactions';

	interface Props {
		assetId: string;
		disabled?: boolean;
		onuse?: (images: { mainUrl: string; hoverUrl: string }) => void;
		/**
		 * The setting, when the request ends. The form keeps its upload control only
		 * when the server says the maker is off; a failed request stays 'unknown'.
		 */
		onsetting?: (setting: ThumbnailMakerSetting) => void;
	}

	let { assetId, disabled = false, onuse, onsetting }: Props = $props();

	let enabled = $state(false);
	/** The settings request failed: the picker says so, because the form shows no upload control. */
	let settingFailed = $state(false);
	let phase = $state<'idle' | 'working' | 'ready' | 'adding' | 'added'>('idle');
	let job = $state<ThumbnailJobView | null>(null);
	let message = $state<string | null>(null);
	let mainName = $state<string | null>(null);
	let hoverName = $state<string | null>(null);

	const files = $derived(job?.result?.files ?? []);
	const mains = $derived(files.filter((file) => file.kind === 'main' && file.check.ok));
	const hovers = $derived(files.filter((file) => file.kind === 'hover' && file.check.ok));

	onMount(() => {
		void thumbnailMakerSettings(assetId).then((settings) => {
			enabled = settings.enabled;
			settingFailed = !settings.known;
			onsetting?.(!settings.known ? 'unknown' : settings.enabled ? 'on' : 'off');
			// The edit form opened: the server gives the run of this listing, or starts one.
			if (settings.autoStart) void make(true);
		});
		return () => {
			if (blockTimer) clearTimeout(blockTimer);
		};
	});

	/** After a refusal that names a wait (the limit, a run in progress): the start button is off until that time. */
	let blocked = $state(false);
	let blockTimer: ReturnType<typeof setTimeout> | null = null;

	/** Shows the text of a refusal. When it names a wait, the start button stays off for that time. */
	function refuse(code: string | undefined, retryAfterSeconds?: number) {
		message = thumbnailErrorText(code, retryAfterSeconds);
		phase = 'idle';
		if (retryAfterSeconds && retryAfterSeconds > 0) {
			blocked = true;
			if (blockTimer) clearTimeout(blockTimer);
			blockTimer = setTimeout(() => (blocked = false), Math.min(retryAfterSeconds, 3600) * 1000);
		}
	}

	/** A press of the button starts a new run. `auto` asks the server for the automatic run of this listing. */
	async function make(auto = false) {
		message = null;
		job = null;
		mainName = null;
		hoverName = null;
		phase = 'working';
		const started = auto ? await autoStartThumbnailRun(assetId) : await startThumbnailRun(assetId);
		if (!('job' in started)) {
			// A listing with no published site, or the service away: the automatic start says nothing. The button stays.
			if (auto && THUMBNAIL_AUTO_QUIET_CODES.includes(started.code)) phase = 'idle';
			else refuse(started.code, started.retryAfterSeconds);
			return;
		}
		// The automatic run may be done already: the first question goes at once.
		const finished = await waitForThumbnailRun(assetId, started.job.jobId, auto ? { firstAt: 0 } : {});
		if (!('job' in finished)) {
			refuse(finished.code, finished.retryAfterSeconds);
			return;
		}
		job = finished.job;
		// The first option of each kind is shown large from the start, so a creator sees an image at once.
		// Nothing is uploaded before "Use these two images".
		const ready = (finished.job.result?.files ?? []).filter((file) => file.check.ok);
		mainName = ready.find((file) => file.kind === 'main')?.name ?? null;
		hoverName = ready.find((file) => file.kind === 'hover')?.name ?? null;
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

	/** The option that the larger view shows, or null. */
	let viewing = $state<ThumbnailJobFile | null>(null);
	let dialog = $state<HTMLDialogElement | null>(null);

	function openLarger(file: ThumbnailJobFile) {
		viewing = file;
		if (dialog && !dialog.open) dialog.showModal();
	}

	const label = (file: ThumbnailJobFile) => OPTION_LABELS[file.option] ?? file.option;
	const showOptions = $derived(
		Boolean(job) && (phase === 'ready' || phase === 'adding' || phase === 'added')
	);
	const sections = $derived([
		{
			title: THUMBNAIL_MAKER_TEXT.pickMain,
			list: mains,
			group: 'main' as const,
			chosen: mains.find((file) => file.name === mainName)
		},
		{
			title: THUMBNAIL_MAKER_TEXT.pickHover,
			list: hovers,
			group: 'hover' as const,
			chosen: hovers.find((file) => file.name === hoverName)
		}
	]);

	const src = (file: ThumbnailJobFile) =>
		job ? thumbnailOptionFileUrl(assetId, job.jobId, file.name) : '';
</script>

{#snippet makeButton()}
	<Button
		type="button"
		variant="outline"
		onclick={() => void make()}
		disabled={disabled || blocked || phase === 'working' || phase === 'adding'}
	>
		{#if phase === 'working'}
			<Loader2 size={16} class="spin" />
		{/if}
		{job ? THUMBNAIL_MAKER_TEXT.buttonAgain : THUMBNAIL_MAKER_TEXT.button}
	</Button>
{/snippet}

{#if enabled}
	<div class="thumbnail-maker" data-testid="thumbnail-maker">
		<p class="hint">{THUMBNAIL_MAKER_TEXT.help}</p>
		{#if !showOptions}
			{@render makeButton()}
		{/if}

		{#if phase === 'working'}
			<p class="hint" role="status">{THUMBNAIL_MAKER_TEXT.working}</p>
			<div class="pair" aria-hidden="true">
				{#each sections as section (section.group)}
					<div class="options">
						<span class="legend">{section.title}</span>
						<div class="placeholder"></div>
					</div>
				{/each}
			</div>
		{/if}
		{#if message}
			<p class="hint error" role="alert">{message}</p>
		{/if}

		{#if showOptions}
			<div class="pair">
				{#each sections as section (section.group)}
					<fieldset class="options">
						<legend class="legend">{section.title}</legend>
						{#if section.chosen}
							{@const chosen = section.chosen}
							<figure class="preview">
								<!-- A click on the image opens the larger view too; the button in the caption is the control with a name. -->
								<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
								<div class="zoom" onclick={() => openLarger(chosen)}>
									<img
										src={src(chosen)}
										alt={`${label(chosen)}, ${chosen.kind} image`}
										width="750"
										height="995"
									/>
								</div>
								<figcaption class="caption">
									<span class="meta"
										><strong>{label(chosen)}</strong><br />WebP, {chosen.check.width} x {chosen
											.check.height}, {Math.ceil(chosen.check.bytes / 1024)} KB</span
									>
									<button class="larger-button" type="button" onclick={() => openLarger(chosen)}>
										{THUMBNAIL_MAKER_TEXT.viewLarger}<span class="sr"
											>: {label(chosen)}, {chosen.kind} image</span
										>
									</button>
								</figcaption>
							</figure>
						{/if}
						<div class="strip">
							{#each section.list as file (file.name)}
								<label class="option">
									<input
										type="radio"
										name={`thumbnail-option-${section.group}`}
										value={file.name}
										checked={(section.group === 'main' ? mainName : hoverName) === file.name}
										onchange={() =>
											section.group === 'main' ? (mainName = file.name) : (hoverName = file.name)}
										disabled={phase === 'adding'}
									/>
									<img src={src(file)} alt="" width="750" height="995" loading="lazy" />
									<span class="check" aria-hidden="true"></span>
									<span class="option-name">{label(file)}</span>
									<span class="state" aria-hidden="true">{THUMBNAIL_MAKER_TEXT.selected}</span>
									{#if file.warnings.length > 0}
										<span class="flag"
											><span aria-hidden="true">!</span><span class="sr"
												>{THUMBNAIL_MAKER_TEXT.hasNote}</span
											></span
										>
									{/if}
								</label>
							{/each}
						</div>
						<!-- Every option with a note is named here, picked or not: the page does not jump on a pick. -->
						{#each section.list as file (file.name)}
							{#each file.warnings as warning (warning.code)}
								<p class="note">
									<span class="flag" aria-hidden="true">!</span>
									<span><strong>{label(file)}:</strong> {thumbnailWarningText(warning)}</span>
								</p>
							{/each}
						{/each}
					</fieldset>
				{/each}
			</div>
			<div class="finish">
				<div class="summary">
					{#each sections as section (section.group)}
						<div class="summary-item">
							{#if section.chosen}
								<img src={src(section.chosen)} alt="" width="750" height="995" />
							{/if}
							<span
								>{section.title}:
								<strong>{section.chosen ? label(section.chosen) : '-'}</strong></span
							>
						</div>
					{/each}
				</div>
				<div class="actions">
					{#if phase !== 'added'}
						<Button
							type="button"
							onclick={use}
							disabled={disabled || phase === 'adding' || !mainName || !hoverName}
						>
							{phase === 'adding' ? THUMBNAIL_MAKER_TEXT.using : THUMBNAIL_MAKER_TEXT.use}
						</Button>
					{/if}
					{@render makeButton()}
				</div>
			</div>
			{#if phase === 'added'}
				<p class="hint success" role="status">{THUMBNAIL_MAKER_TEXT.used}</p>
			{/if}
		{/if}

		<dialog
			class="larger"
			bind:this={dialog}
			onclose={() => (viewing = null)}
			aria-label={viewing ? `${label(viewing)}, ${viewing.kind} image` : undefined}
		>
			{#if viewing}
				<div class="larger-head">
					<span class="name"
						>{label(viewing)}, {viewing.kind === 'main'
							? THUMBNAIL_MAKER_TEXT.pickMain
							: THUMBNAIL_MAKER_TEXT.pickHover}</span
					>
					<Button type="button" variant="outline" onclick={() => dialog?.close()}
						>{THUMBNAIL_MAKER_TEXT.close}</Button
					>
				</div>
				<img
					src={src(viewing)}
					alt={`${label(viewing)}, ${viewing.kind} image`}
					width="750"
					height="995"
				/>
			{/if}
		</dialog>
	</div>
{:else if settingFailed}
	<p class="hint error" role="alert">{THUMBNAIL_MAKER_TEXT.unavailable}</p>
{/if}

<style>
	/* Layout: the main image and the hover image next to each other, each shown large, with its
	   options as a row of 4 small tiles under it. A phone gets one column. */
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
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.hint {
		margin: 0;
		font-size: var(--text-body-sm);
		color: var(--color-fg-secondary);
	}
	.hint.error {
		color: var(--color-error-ink, var(--color-error, #cf222e));
	}
	.hint.success {
		color: var(--color-success-ink, var(--color-success, #1a7f37));
	}
	.pair {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		gap: var(--space-sm);
		width: 100%;
		max-width: 58rem;
	}
	.options {
		display: flex;
		flex-direction: column;
		gap: var(--space-xs);
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.legend {
		padding: 0;
		font-size: var(--text-body-sm);
		font-weight: var(--font-medium);
		color: var(--color-fg-primary);
	}
	.preview {
		display: flex;
		flex-direction: column;
		gap: var(--space-xs);
		margin: 0;
	}
	.zoom {
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-md);
		overflow: hidden;
		background: var(--color-bg-subtle);
		cursor: zoom-in;
	}
	.zoom img,
	.placeholder {
		display: block;
		width: 100%;
		height: auto;
		aspect-ratio: 750 / 995;
	}
	.placeholder {
		height: 160px;
		aspect-ratio: auto;
		border: 1px dashed var(--color-border-strong);
		border-radius: var(--radius-md);
		background: var(--color-bg-subtle);
		animation: thumbnail-maker-wait 1.6s ease-in-out infinite alternate;
	}
	@keyframes thumbnail-maker-wait {
		to {
			opacity: 0.55;
		}
	}
	.caption {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-sm);
		font-size: var(--text-caption);
	}
	.name {
		color: var(--color-fg-primary);
		font-weight: var(--font-medium);
	}
	.meta {
		color: var(--color-fg-secondary);
	}
	.larger-button {
		flex: none;
		min-height: 44px;
		padding: 0 14px;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--color-fg-primary);
		font: inherit;
		font-weight: var(--font-medium);
		cursor: zoom-in;
	}
	.larger-button:focus-visible {
		outline: 2px solid var(--color-fg-primary);
		outline-offset: 2px;
		border-radius: var(--radius-md);
	}
	.strip {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 4px;
	}
	.option {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		/* Room for the ring of the chosen tile and the line of the tile in focus. */
		padding: 8px;
		font-size: var(--text-caption);
		line-height: 1.3;
		color: var(--color-fg-secondary);
		cursor: pointer;
	}
	.option-name {
		overflow-wrap: anywhere;
	}
	.option input {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: 0;
		opacity: 0;
	}
	.option img {
		display: block;
		width: 100%;
		height: auto;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-md);
	}
	.option:hover img {
		border-color: var(--color-fg-secondary);
	}
	/* The chosen tile: a ring with a gap in the surface colour (it reads on a blue image too), and a check. */
	.option input:checked + img {
		border-color: transparent;
		box-shadow:
			0 0 0 2px var(--color-bg-surface),
			0 0 0 5px var(--color-info);
	}
	/* Keyboard focus is a line in the text colour outside that ring, on the image of any tile, chosen or not. */
	.option input:focus-visible + img {
		outline: 3px solid var(--color-fg-primary);
		outline-offset: 5px;
	}
	.check {
		position: absolute;
		top: 14px;
		right: 14px;
		display: none;
		width: 22px;
		height: 22px;
		border: 2px solid #fff;
		border-radius: var(--radius-full);
		background: var(--color-info);
	}
	.check::after {
		content: '';
		position: absolute;
		left: 6px;
		top: 2.5px;
		width: 5px;
		height: 9px;
		border: solid #fff;
		border-width: 0 2px 2px 0;
		transform: rotate(45deg);
	}
	.option input:checked ~ .check {
		display: block;
	}
	.option input:checked ~ .option-name {
		color: var(--color-fg-primary);
	}
	.flag {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		border-radius: var(--radius-full);
		background: #ffd98a;
		color: #4d3300;
		font-size: var(--text-caption);
		font-weight: 700;
		line-height: 1;
	}
	.option .flag {
		position: absolute;
		top: 14px;
		left: 14px;
		border: 2px solid #fff;
		box-sizing: content-box;
	}
	/* A wide column: the large image at the left, the 4 options as a 2 x 2 grid of tiles at the right. */
	@container (min-width: 40rem) {
		.options {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			column-gap: var(--space-md);
			align-items: start;
		}
		.options > .legend,
		.options > .note,
		.options > .placeholder {
			grid-column: 1 / -1;
		}
		.strip {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			/* The first row of tiles starts level with the large image. */
			margin-top: -8px;
		}
		.option {
			font-size: var(--text-body-sm);
		}
	}
	/* A narrow column (a phone): the 4 options are a 2 x 2 grid of larger tiles. The large image is not
	   in the page; "View larger" opens the chosen option on the full screen. */
	@container (max-width: 39.99rem) {
		.zoom {
			display: none;
		}
		.caption {
			flex-direction: column;
			align-items: stretch;
			gap: var(--space-xs);
		}
		.strip {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.option {
			font-size: var(--text-body-sm);
		}
		.option-name {
			overflow-wrap: break-word;
		}
	}
	.note {
		display: flex;
		align-items: flex-start;
		gap: var(--space-xs);
		max-width: 58rem;
		margin: 0;
		padding: var(--space-xs) var(--space-sm);
		border: 1px solid color-mix(in srgb, var(--color-warning, #9a6700) 45%, transparent);
		border-radius: var(--radius-md);
		background: color-mix(in srgb, var(--color-warning, #9a6700) 12%, transparent);
		color: var(--color-fg-primary);
		font-size: var(--text-caption);
	}
	/* The two images that go into the listing, next to each other, above the button that uses them. */
	.summary {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-sm);
		flex: 1 1 100%;
		min-width: 0;
		margin: 0;
		font-size: var(--text-body-sm);
		color: var(--color-fg-secondary);
	}
	.summary-item {
		display: flex;
		align-items: center;
		gap: var(--space-sm);
		min-width: 0;
	}
	.summary img {
		flex: none;
		width: 144px;
		height: auto;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-sm, 4px);
	}
	.summary strong,
	.meta strong {
		color: var(--color-fg-primary);
		font-weight: var(--font-medium);
	}
	.summary strong {
		display: block;
	}
	/* One box: the two chosen images and the button that uses them. */
	.finish {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-md);
		width: 100%;
		max-width: 58rem;
		padding: var(--space-sm);
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-md);
	}
	/* The word "Selected" under the name of the chosen tile. The line has its room on each tile: nothing moves on a pick. */
	.state {
		visibility: hidden;
		margin-top: -6px;
		color: var(--color-fg-primary);
		font-weight: var(--font-semibold, 600);
	}
	.option input:checked ~ .state {
		visibility: visible;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-sm);
	}
	/* The larger view: the image at its real size (750 x 995) when the window has the room; the window scrolls. */
	.larger {
		max-width: calc(100vw - 1rem);
		max-height: calc(100dvh - 1rem);
		padding: 0;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-lg);
		background: var(--color-bg-surface);
		color: var(--color-fg-primary);
		overflow: auto;
	}
	.larger::backdrop {
		background: rgba(0, 0, 0, 0.8);
	}
	.larger-head {
		position: sticky;
		top: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-md);
		padding: var(--space-sm) var(--space-md);
		background: var(--color-bg-surface);
		border-bottom: 1px solid var(--color-border-default);
	}
	.larger img {
		display: block;
		width: min(750px, calc(100vw - 1rem));
		max-width: none;
		height: auto;
	}
	.larger-head :global(.btn) {
		min-height: 44px;
	}
	/* A shade at the lower edge of the window: the image goes on under it. */
	.larger::after {
		content: '';
		position: sticky;
		bottom: 0;
		display: block;
		height: 40px;
		margin-top: -40px;
		background: linear-gradient(rgba(8, 8, 8, 0), rgba(8, 8, 8, 0.45));
		pointer-events: none;
	}
	@media (max-width: 640px) {
		.summary-item {
			flex-direction: column;
			align-items: flex-start;
			gap: var(--space-xs);
		}
		.summary img {
			width: 100%;
		}
		.larger[open] {
			display: flex;
			flex-direction: column;
		}
		.larger img {
			margin-block: auto;
		}
		.larger {
			width: 100vw;
			max-width: 100vw;
			height: 100dvh;
			max-height: 100dvh;
			border-radius: 0;
		}
		.larger img {
			width: 100vw;
		}
		/* The image fits the screen here: no shade. */
		.larger::after {
			display: none;
		}
		.thumbnail-maker > :global(.btn),
		.actions,
		.actions > :global(.btn) {
			width: 100%;
		}
		.thumbnail-maker :global(.btn) {
			min-height: 48px;
			height: auto;
			white-space: normal;
		}
	}
	:global(.thumbnail-maker .spin) {
		animation: thumbnail-maker-spin 1s linear infinite;
	}
	@keyframes thumbnail-maker-spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.placeholder,
		:global(.thumbnail-maker .spin) {
			animation: none;
		}
	}
</style>
