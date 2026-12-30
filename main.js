'use strict';

const { Plugin, PluginSettingTab, Setting } = require('obsidian');

const DEFAULT_SETTINGS = {
	leftIcon: true,
	leftEdge: true,
	rightIcon: true,
	rightEdge: true,
	leftAutoFit: true,
	rightAutoFit: true,
	overlay: false,
	holdWhileTyping: true,
	openDelay: 120, // ms the mouse must rest on an icon or edge
	closeDelay: 250, // ms of grace after the mouse leaves
	edgeSize: 5, // px, thickness of the hover strip at each window edge
	maxWidth: 80, // percent of the window
};

const LEAVE_TOLERANCE_PX = 8; // slack past the sidebar border (covers the resize handle)
const DOUBLE_CLICK_MS = 250;
const REFLEX_CLICK_MS = 500; // a click this soon after a hover-open does not close it
const HEADER_EDGE_PX = 5; // thickest edge beside the tab bar and note header, so their buttons stay reachable
const MIN_WIDTH_PX = 200;
const FIT_DEBOUNCE_MS = 80;
const TEXT_SLACK_PX = 4; // avoids an ellipsis caused by sub-pixel rounding

const OVERLAYS = '.menu, .modal-container, .suggestion-container, .popover';
const BLOCKING_OVERLAYS = '.menu, .modal-container';
const TEXT_FIELDS =
	'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="color"])';

const px = (value) => parseFloat(value) || 0;

/* ---------- width measurement ---------- */

const canvas = { ctx: null, font: '', widths: new Map() };

function textWidth(text, font) {
	if (!canvas.ctx) canvas.ctx = document.createElement('canvas').getContext('2d');
	if (font !== canvas.font) {
		canvas.font = font;
		canvas.ctx.font = font;
		canvas.widths.clear();
	}
	let width = canvas.widths.get(text);
	if (width === undefined) {
		width = canvas.ctx.measureText(text).width;
		canvas.widths.set(text, width);
	}
	return width;
}

/** Width at which every open row of the visible left-hand tree shows its full text. */
function measureTree(app, split) {
	const splitRect = split.containerEl.getBoundingClientRect();
	const range = document.createRange();
	const rendered = new Map(); // row element -> { left, right, font }
	let needed = 0;

	for (const row of split.containerEl.querySelectorAll('.tree-item-self')) {
		if (row.offsetParent === null) continue;
		const inner = row.querySelector('.tree-item-inner');
		if (!inner) continue;

		const rowRect = row.getBoundingClientRect();
		const left = inner.getBoundingClientRect().left - splitRect.left;
		const right = Math.max(0, splitRect.right - rowRect.right) + px(getComputedStyle(row).paddingRight);
		const font = getComputedStyle(inner).font;

		range.selectNodeContents(inner);
		const text = Math.max(range.getBoundingClientRect().width, textWidth(inner.textContent, font));

		// Badges after the name, such as the "PDF" tag. Capped so that an element
		// which stretches with the sidebar cannot make it grow forever.
		let badges = 0;
		for (let el = inner.nextElementSibling; el; el = el.nextElementSibling) {
			badges += Math.min(el.getBoundingClientRect().width, 120);
		}

		rendered.set(row, { left, right, font });
		needed = Math.max(needed, left + text + badges + right);
	}

	return Math.max(needed, measureUnrenderedFiles(app, split, rendered));
}

/**
 * The file explorer only puts rows near the viewport in the DOM. Estimate the
 * rest from their text and the indentation of the rows that are rendered.
 */
function measureUnrenderedFiles(app, split, rendered) {
	const leaf = app.workspace
		.getLeavesOfType('file-explorer')
		.find((l) => split.containerEl.contains(l.view.containerEl) && l.view.containerEl.offsetParent !== null);
	const items = leaf?.view.fileItems;
	if (!items) return 0;

	const depthOf = (path) => path.split('/').length;
	const leftAtDepth = new Map();
	const pending = [];
	let sample = null;

	for (const [path, item] of Object.entries(items)) {
		if (path === '/' || !isTreeItemOpen(items, path)) continue;
		const metrics = rendered.get(item.selfEl);
		if (metrics) {
			const depth = depthOf(path);
			leftAtDepth.set(depth, Math.max(leftAtDepth.get(depth) ?? 0, metrics.left));
			sample = metrics;
		} else {
			pending.push([path, item]);
		}
	}
	if (!sample) return 0;

	const depths = [...leftAtDepth.keys()].sort((a, b) => a - b);
	const first = depths[0];
	const last = depths[depths.length - 1];
	const step = last > first ? (leftAtDepth.get(last) - leftAtDepth.get(first)) / (last - first) : 20;
	const leftFor = (depth) => leftAtDepth.get(depth) ?? leftAtDepth.get(last) + (depth - last) * step;

	let needed = 0;
	for (const [path, item] of pending) {
		const text = item.innerEl?.textContent || item.file?.basename || item.file?.name || '';
		const extension = item.file?.extension;
		const badge = extension && extension !== 'md' ? 50 : 0;
		needed = Math.max(needed, leftFor(depthOf(path)) + textWidth(text, sample.font) + badge + sample.right);
	}
	return needed;
}

function isTreeItemOpen(items, path) {
	for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
		if (items[path.slice(0, i)]?.collapsed) return false;
	}
	return true;
}

/** Width at which every icon in the top row of the right sidebar is visible. */
function measureTopIcons(app, split) {
	const bar = split.containerEl.querySelector('.workspace-tab-header-container');
	const inner = bar?.querySelector('.workspace-tab-header-container-inner');
	const tabs = [...(inner?.querySelectorAll('.workspace-tab-header') ?? [])].filter((el) => el.offsetParent !== null);
	if (!tabs.length) return 0;

	const extras = (el, props) => {
		const style = getComputedStyle(el);
		return props.reduce((sum, prop) => sum + px(style[prop]), 0);
	};
	const margins = ['marginLeft', 'marginRight'];
	const padding = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'];

	let needed =
		tabs[tabs.length - 1].getBoundingClientRect().right -
		tabs[0].getBoundingClientRect().left +
		extras(tabs[0], ['marginLeft']) +
		extras(tabs[tabs.length - 1], ['marginRight']) +
		extras(inner, [...margins, ...padding]) +
		extras(bar, [...margins, ...padding]);

	for (const el of bar.children) {
		if (el === inner || el.classList.contains('workspace-tab-header-spacer') || el.offsetParent === null) continue;
		needed += el.getBoundingClientRect().width + extras(el, margins);
	}
	return needed;
}

/* ---------- one sidebar ---------- */

class HoverSidebar {
	constructor(plugin, side) {
		this.plugin = plugin;
		this.app = plugin.app;
		this.side = side;
		this.split = null;
		this.hoverOpen = false; // open because of hover, so it closes when the mouse leaves
		this.openingByHover = false;
		this.pinOnDoubleClick = false;
		this.suppressed = false; // closed on purpose: do not reopen until the mouse leaves the icon/edge
		this.openedAt = 0;
		this.openTimer = this.closeTimer = this.clickTimer = this.fitTimer = null;
		this.frame = null;
		this.observer = new MutationObserver(() => this.queueFit());
	}

	/** Hooks the current split. Loading a saved workspace replaces the split object. */
	attach() {
		const split = this.app.workspace[this.side + 'Split'];
		if (split === this.split) return;
		this.detach();
		if (!split?.containerEl) return;
		this.split = split;

		// Wrapping these catches every way of opening or closing: hotkeys,
		// commands, other plugins and our own calls.
		const { expand, collapse } = split;
		const wrappedExpand = (...args) => {
			const wasCollapsed = split.collapsed;
			if (wasCollapsed) this.setOverlay(this.openingByHover);
			const result = expand.apply(split, args);
			if (wasCollapsed && !split.collapsed) this.onOpened();
			return result;
		};
		const wrappedCollapse = (...args) => {
			const wasCollapsed = split.collapsed;
			const result = collapse.apply(split, args);
			if (!wasCollapsed && split.collapsed) this.onClosed();
			return result;
		};
		split.expand = wrappedExpand;
		split.collapse = wrappedCollapse;
		this.unwrap = () => {
			if (split.expand === wrappedExpand) split.expand = expand;
			if (split.collapse === wrappedCollapse) split.collapse = collapse;
		};
		this.observer.observe(split.containerEl, { childList: true, subtree: true });
		this.showPinned();
	}

	detach() {
		this.clearTimers();
		this.observer.disconnect();
		this.unwrap?.();
		this.unwrap = null;
		if (this.split) this.setOverlay(false);
		this.split = null;
		this.hoverOpen = false;
		this.showPinned();
	}

	/** Every open sidebar that will not close by itself counts as pinned. */
	showPinned() {
		const pinned = !!this.split && !this.split.collapsed && !this.hoverOpen;
		document.body.classList.toggle(`sidebars-on-hover-${this.side}-pinned`, pinned);
	}

	/** Switches an open sidebar between pinned and hover mode. */
	setHoverOpen(hoverOpen) {
		this.hoverOpen = hoverOpen;
		this.setOverlay(hoverOpen);
		this.showPinned();
	}

	/**
	 * Floats the sidebar over the note instead of pushing it. The class is kept
	 * while closing, so the note does not move during the closing animation.
	 */
	setOverlay(wanted) {
		const { workspace } = this.app;
		const el = this.split.containerEl;
		const overlay = wanted && this.plugin.settings.overlay;
		el.classList.toggle('sidebars-on-hover-overlay', overlay);
		if (!overlay) return;
		// With the sidebar out of the flow, the note area starts where the sidebar
		// should: next to the ribbon on the left, at the window edge on the right.
		const outer = workspace.containerEl.getBoundingClientRect();
		const root = workspace.rootSplit.containerEl.getBoundingClientRect();
		const offset = this.side === 'left' ? root.left - outer.left : outer.right - root.right;
		el.style.setProperty('--sidebars-on-hover-offset', `${Math.max(0, offset)}px`);
	}

	clearTimers() {
		for (const name of ['openTimer', 'closeTimer', 'clickTimer', 'fitTimer']) {
			clearTimeout(this[name]);
			this[name] = null;
		}
		cancelAnimationFrame(this.frame);
	}

	onOpened() {
		this.clearTimers();
		this.hoverOpen = this.openingByHover;
		this.openedAt = Date.now();
		this.showPinned();
		this.fitWhenSettled();
	}

	onClosed() {
		this.clearTimers();
		this.hoverOpen = false;
		this.showPinned();
		const { pointer } = this.plugin;
		this.suppressed = !!pointer && this.inTrigger(pointer);
	}

	openByHover() {
		this.openingByHover = true;
		try {
			this.split.expand();
		} finally {
			this.openingByHover = false;
		}
	}

	/* ----- pointer ----- */

	ownsToggle(target) {
		return !!target?.closest?.(`.sidebar-toggle-button.mod-${this.side}`);
	}

	inTrigger(pointer) {
		return this.ownsToggle(pointer.target) || this.atEdge(pointer);
	}

	/** Like inTrigger, but only for the triggers enabled in the settings. */
	wantsOpen(pointer) {
		const { settings } = this.plugin;
		return (
			(settings[this.side + 'Icon'] && this.ownsToggle(pointer.target)) ||
			(settings[this.side + 'Edge'] && this.atEdge(pointer))
		);
	}

	atEdge(pointer) {
		const { x, y } = pointer;
		const { edgeSize } = this.plugin.settings;
		const area = this.app.workspace.containerEl.getBoundingClientRect();
		if (y < area.top || y > area.bottom) return false; // keeps the window buttons usable
		const within = (size) => (this.side === 'left' ? x < size : x >= window.innerWidth - size);
		return within(edgeSize) && (within(HEADER_EDGE_PX) || !this.besideHeader(pointer));
	}

	/** At the height of the top tab bar and note header, or over those of a lower pane. */
	besideHeader({ y, target }) {
		if (target?.closest?.('.workspace-tab-header-container, .view-header')) return true;
		const bar = this.app.workspace.rootSplit.containerEl.querySelector('.workspace-tab-header-container');
		const header = [...(bar?.parentElement.querySelectorAll('.view-header') ?? [])].find((el) => el.offsetParent !== null);
		return y < Math.max(bar?.getBoundingClientRect().bottom ?? 0, header?.getBoundingClientRect().bottom ?? 0);
	}

	/** On the left this includes the ribbon's width, which lies between the edge and the sidebar. */
	inSidebar({ x, y }) {
		const rect = this.split.containerEl.getBoundingClientRect();
		if (y < rect.top) return false;
		return this.side === 'left' ? x <= rect.right + LEAVE_TOLERANCE_PX : x >= rect.left - LEAVE_TOLERANCE_PX;
	}

	isTyping() {
		if (!this.plugin.settings.holdWhileTyping) return false;
		const el = document.activeElement;
		return !!el?.matches?.(TEXT_FIELDS) && this.split.containerEl.contains(el);
	}

	shouldStayOpen() {
		const { pointer } = this.plugin;
		if (this.isTyping()) return true;
		if (!pointer) return false;
		return (
			pointer.pressed || // dragging a file or the resize handle
			!!pointer.target?.closest?.(OVERLAYS) ||
			!!document.querySelector(BLOCKING_OVERLAYS) ||
			this.inTrigger(pointer) ||
			this.inSidebar(pointer)
		);
	}

	onPointer(pointer) {
		if (!this.split) return;

		if (!this.split.collapsed) {
			clearTimeout(this.openTimer);
			this.openTimer = null;
			if (!this.hoverOpen) return;
			if (this.shouldStayOpen()) {
				clearTimeout(this.closeTimer);
				this.closeTimer = null;
			} else {
				this.closeTimer ??= setTimeout(() => {
					this.closeTimer = null;
					if (this.hoverOpen && !this.shouldStayOpen()) this.split.collapse();
				}, this.plugin.settings.closeDelay);
			}
			return;
		}

		this.hoverOpen = false;
		if (!pointer || !this.inTrigger(pointer)) this.suppressed = false;
		if (!pointer || !this.wantsOpen(pointer) || this.suppressed || pointer.pressed || document.querySelector(BLOCKING_OVERLAYS)) {
			clearTimeout(this.openTimer);
			this.openTimer = null;
		} else {
			this.openTimer ??= setTimeout(() => {
				this.openTimer = null;
				if (this.split.collapsed) this.openByHover();
			}, this.plugin.settings.openDelay);
		}
	}

	/* ----- icon clicks: single = open/close, double = pin/unpin ----- */

	onToggleClick() {
		if (this.clickTimer) {
			clearTimeout(this.clickTimer);
			this.clickTimer = null;
			this.setHoverOpen(!this.pinOnDoubleClick);
			return;
		}

		this.pinOnDoubleClick = this.split.collapsed || this.hoverOpen;
		const reflex = this.hoverOpen && Date.now() - this.openedAt < REFLEX_CLICK_MS;
		const closeAfterwards = !this.split.collapsed && !reflex;
		if (this.split.collapsed) {
			if (this.plugin.settings[this.side + 'Icon']) this.openByHover();
			else this.split.expand();
		}

		// Wait for a possible second click, so a double click never flickers.
		this.clickTimer = setTimeout(() => {
			this.clickTimer = null;
			if (closeAfterwards) this.split.collapse();
		}, DOUBLE_CLICK_MS);
	}

	/* ----- width ----- */

	/** Fits once Obsidian's opening animation has stopped changing the width. */
	fitWhenSettled() {
		let previous = -1;
		let stable = 0;
		let frames = 0;
		const check = () => {
			if (!this.split || this.split.collapsed) return;
			const { width } = this.split.containerEl.getBoundingClientRect();
			stable = width > 0 && Math.abs(width - previous) < 0.5 ? stable + 1 : 0;
			previous = width;
			if (stable >= 3 || ++frames > 90) this.fit(true);
			else this.frame = requestAnimationFrame(check);
		};
		this.frame = requestAnimationFrame(check);
	}

	queueFit() {
		if (!this.split || this.split.collapsed) return;
		clearTimeout(this.fitTimer);
		this.fitTimer = setTimeout(() => this.fit(false), FIT_DEBOUNCE_MS);
	}

	/**
	 * While the sidebar stays open it only grows. Shrinking it, for example after
	 * a folder is collapsed, would pull it out from under the mouse and close it.
	 */
	fit(allowShrink) {
		const { split } = this;
		if (!split || split.collapsed || this.plugin.pointer?.pressed) return;
		if (!this.plugin.settings[this.side + 'AutoFit']) return; // Obsidian restores the last width by itself
		const measured = this.side === 'left' ? measureTree(this.app, split) : measureTopIcons(this.app, split);
		if (!measured) return; // nothing to measure in this view: keep the current width

		const limit = (window.innerWidth * this.plugin.settings.maxWidth) / 100;
		const target = Math.ceil(Math.min(Math.max(measured + TEXT_SLACK_PX, MIN_WIDTH_PX), limit));
		const current = split.containerEl.getBoundingClientRect().width;
		if (Math.abs(target - current) <= 1 || (target < current && !allowShrink)) return;
		split.setSize(target);
		this.app.workspace.requestResize?.();
	}
}

/* ---------- settings ---------- */

class SidebarsOnHoverSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		this.containerEl.empty();

		this.toggle('overlay', 'Float over the note', 'Sidebars opened by hover slide over the note instead of pushing it aside. Pinned sidebars always sit beside the note.');
		this.toggle('holdWhileTyping', 'Stay open while typing', 'Keep the sidebar open while a text field in it is focused, such as search or a file being renamed.');

		this.heading('Left sidebar');
		this.toggle('leftIcon', 'Open from the icon', 'Open when the mouse rests on the left sidebar icon.');
		this.toggle('leftEdge', 'Open from the window edge', 'Open when the mouse rests on the left edge of the window.');
		this.toggle('leftAutoFit', 'Auto-fit', 'Open wide enough to show the longest name in the open file tree. Turn off to keep the width you drag it to.');

		this.heading('Right sidebar');
		this.toggle('rightIcon', 'Open from the icon', 'Open when the mouse rests on the right sidebar icon.');
		this.toggle('rightEdge', 'Open from the window edge', 'Open when the mouse rests on the right edge of the window.');
		this.toggle('rightAutoFit', 'Auto-fit', 'Open wide enough to show all of the top icons. Turn off to keep the width you drag it to.');

		this.heading('Timing and size');
		this.slider('openDelay', 'Open delay', 'How long the mouse must rest before a sidebar opens, in milliseconds.', 0, 1000, 10);
		this.slider('closeDelay', 'Close delay', 'How long a sidebar stays open after the mouse leaves it, in milliseconds.', 0, 2000, 50);
		this.slider('edgeSize', 'Edge thickness', 'Width of the area at the window edge that opens a sidebar, in pixels.', 1, 50, 1);
		this.slider('maxWidth', 'Auto-fit maximum width', 'The widest a sidebar may open, as a percentage of the window.', 20, 90, 5);
	}

	heading(name) {
		new Setting(this.containerEl).setName(name).setHeading();
	}

	toggle(key, name, desc) {
		new Setting(this.containerEl)
			.setName(name)
			.setDesc(desc)
			.addToggle((c) => c.setValue(this.plugin.settings[key]).onChange((value) => this.plugin.changeSetting(key, value)));
	}

	slider(key, name, desc, min, max, step) {
		new Setting(this.containerEl)
			.setName(name)
			.setDesc(desc)
			.addSlider((c) =>
				c
					.setLimits(min, max, step)
					.setValue(this.plugin.settings[key])
					.setDynamicTooltip()
					.onChange((value) => this.plugin.changeSetting(key, value))
			);
	}
}

/* ---------- plugin ---------- */

module.exports = class SidebarsOnHoverPlugin extends Plugin {
	async onload() {
		this.pointer = null;
		this.settings = { ...DEFAULT_SETTINGS };
		this.sidebars = [new HoverSidebar(this, 'left'), new HoverSidebar(this, 'right')];
		Object.assign(this.settings, await this.loadData());
		if (this.unloaded) return;
		this.addSettingTab(new SidebarsOnHoverSettingTab(this.app, this));
		this.app.workspace.onLayoutReady(() => this.start());
	}

	start() {
		if (this.unloaded) return;
		const { workspace } = this.app;
		workspace.containerEl.classList.add('sidebars-on-hover-workspace');
		this.sidebars.forEach((s) => s.attach());

		this.registerEvent(
			workspace.on('layout-change', () => {
				for (const s of this.sidebars) {
					s.attach();
					s.queueFit();
				}
			})
		);
		// Do not save a hover-opened sidebar as open for the next session.
		this.registerEvent(workspace.on('quit', () => this.closeHoverOpened()));

		const move = (e) => this.onMouse(e);
		this.registerDomEvent(window, 'mousemove', move, { capture: true, passive: true });
		// Also fires on entering an embedded page, which swallows mousemove.
		this.registerDomEvent(window, 'mouseover', move, { capture: true, passive: true });
		this.registerDomEvent(document.documentElement, 'mouseleave', (e) => this.onLeaveWindow(e));
		this.registerDomEvent(window, 'click', (e) => this.onClick(e), { capture: true });
		// Typing finished: check again without waiting for the mouse to move.
		this.registerDomEvent(window, 'focusout', () => {
			setTimeout(() => this.sidebars.forEach((s) => s.onPointer(this.pointer)), 0);
		});
	}

	async changeSetting(key, value) {
		this.settings[key] = value;
		if (key === 'overlay') {
			for (const s of this.sidebars) if (s.hoverOpen) s.setOverlay(true);
		}
		await this.saveData(this.settings);
	}

	onunload() {
		this.unloaded = true;
		this.closeHoverOpened();
		this.sidebars.forEach((s) => s.detach());
		this.app.workspace.containerEl.classList.remove('sidebars-on-hover-workspace');
	}

	closeHoverOpened() {
		for (const s of this.sidebars) if (s.hoverOpen) s.split.collapse();
	}

	onMouse(e) {
		this.pointer = { x: e.clientX, y: e.clientY, target: e.target, pressed: e.buttons !== 0 };
		this.sidebars.forEach((s) => s.onPointer(this.pointer));
	}

	onLeaveWindow(e) {
		if (this.pointer?.pressed) return;
		// With a hidden title bar, empty tab-bar space drags the window and reports
		// the mouse as having left, although it is still over the sidebar.
		const { clientX: x, clientY: y } = e;
		const overTabBar = this.sidebars.some((s) => {
			const bar = s.hoverOpen && s.split.containerEl.querySelector('.workspace-tab-header-container');
			if (!bar) return false;
			const r = bar.getBoundingClientRect();
			return x > Math.max(r.left, 2) && x < Math.min(r.right, window.innerWidth - 2) && y > Math.max(r.top, 2) && y < r.bottom;
		});
		if (overTabBar) return;
		this.pointer = null;
		this.sidebars.forEach((s) => s.onPointer(null));
	}

	onClick(e) {
		if (!e.isTrusted || e.button !== 0) return; // scripted clicks keep the native behaviour
		const sidebar = this.sidebars.find((s) => s.split && s.ownsToggle(e.target));
		if (!sidebar) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		sidebar.onToggleClick();
	}
};
