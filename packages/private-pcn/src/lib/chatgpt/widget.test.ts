import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

class Element {
  textContent = '';
  value = '';
  hidden = false;
  disabled = false;
  className = '';
  currentTime = 0;
  currentSrc = '';
  duration = 120;
  paused = true;
  children: Element[] = [];
  attrs: Record<string, string> = {};
  onclick?: () => Promise<void>;
  onsubmit?: (event: unknown) => void;
  onloadedmetadata?: () => void;
  append(...nodes: Element[]) {
    this.children.push(...nodes);
  }
  replaceChildren() {
    this.children = [];
  }
  setAttribute(key: string, value: string) {
    this.attrs[key] = value;
  }
  removeAttribute(key: string) {
    delete this.attrs[key];
    if (key === 'src') this.currentSrc = '';
  }
  pause() {
    this.paused = true;
  }
  load() {}
  canPlayType() {
    return 'probably';
  }
  set src(value: string) {
    this.currentSrc = value;
  }
}
function fixture() {
  const nodes = new Map<string, Element>();
  const node = (id: string) => {
    if (!nodes.has(id)) nodes.set(id, new Element());
    return nodes.get(id)!;
  };
  const sent: { id?: number; method: string; params: any }[] = [];
  let listener: (event: unknown) => void;
  const parent = {
    postMessage(message: any) {
      sent.push(message);
    }
  };
  const window = {
    parent,
    addEventListener(_name: string, fn: typeof listener) {
      listener = fn;
    }
  };
  runInNewContext(readFileSync(new URL('./widget-runtime.js', import.meta.url), 'utf8'), {
    document: { getElementById: node, createElement: () => new Element() },
    window,
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval() {},
    Date,
    Map,
    Promise,
    Error,
    JSON,
    crypto: { randomUUID: () => 'fixture-request' }
  });
  const reply = async (message: any, result: any, source: unknown = parent) => {
    listener({ source, data: { jsonrpc: '2.0', id: message.id, result } });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };
  const notify = async (params: any, method = 'ui/notifications/tool-result') => {
    listener({ source: parent, data: { jsonrpc: '2.0', method, params } });
    await Promise.resolve();
  };
  return { node, sent, reply, notify, parent };
}
const lesson = {
  video: {
    id: 'lesson-a',
    title: '<script>private source</script>',
    description: 'Synthetic fixture',
    series: 'Fixture'
  },
  lesson: { transcript: 'Synthetic permitted source.' },
  progress: { position: 12 }
};

describe('PCN widget MCP bridge', () => {
  it('initializes supported layouts and ignores messages from unrelated windows', async () => {
    const f = fixture();
    const init = f.sent[0];
    expect(init.method).toBe('ui/initialize');
    expect(init.params.appCapabilities.availableDisplayModes).toEqual(['inline', 'fullscreen']);
    await f.reply(init, {}, {});
    expect(f.sent).toHaveLength(1);
    await f.reply(init, { hostContext: { availableDisplayModes: ['fullscreen'] } });
    expect(f.sent.find((m) => m.method === 'tools/call')?.params.name).toBe('pcn_browse');
    expect(f.node('expand').hidden).toBe(false);
  });

  it('renders untrusted lesson titles as text and clears selected content on access denial', async () => {
    const f = fixture();
    await f.reply(f.sent[0], {});
    await f.notify({ structuredContent: lesson });
    expect(f.node('lesson-title').textContent).toBe(lesson.video.title);
    expect(f.node('transcript').textContent).toBe('Synthetic permitted source.');
    const click = f.node('play').onclick!();
    const playback = f.sent.findLast((m) => m.method === 'tools/call')!;
    await f.reply(playback, {
      isError: true,
      content: [{ type: 'text', text: 'Expired authentication.' }]
    });
    await click;
    expect(f.node('lesson-view').hidden).toBe(true);
    expect(f.node('notice').textContent).toBe('Expired authentication.');
    expect(f.sent.findLast((m) => m.method === 'ui/update-model-context')?.params.content).toEqual(
      []
    );
  });

  it('uses only private playback metadata and excludes its URL from model context', async () => {
    const f = fixture();
    await f.reply(f.sent[0], {});
    await f.notify({ structuredContent: lesson });
    const click = f.node('play').onclick!();
    const playback = f.sent.findLast((m) => m.method === 'tools/call')!;
    await f.reply(playback, {
      structuredContent: { hlsUrl: 'https://unsafe.example/public' },
      _meta: { playback: { hlsUrl: 'https://stream.example/signed-secret' } }
    });
    await click;
    expect(f.node('video').currentSrc).toBe('https://stream.example/signed-secret');
    expect(
      JSON.stringify(f.sent.filter((m) => m.method === 'ui/update-model-context'))
    ).not.toContain('signed-secret');
  });
  it('saves captured lesson progress and retains selection for recoverable errors', async () => {
    const f = fixture();
    await f.reply(f.sent[0], {});
    await f.notify({ structuredContent: lesson });
    f.node('video').currentTime = 31;
    const click = f.node('save-position').onclick!();
    const call = f.sent.findLast((m) => m.method === 'tools/call')!;
    expect(call.params.arguments).toMatchObject({
      network_slug: 'create-something',
      id: 'lesson-a',
      action: 'position',
      position: 31
    });
    await f.reply(call, {
      isError: true,
      content: [{ type: 'text', text: 'Temporary upstream failure.' }]
    });
    await click;
    expect(f.node('lesson-view').hidden).toBe(false);
    const retry = f.node('save-position').onclick!();
    await f.reply(
      f.sent.findLast((m) => m.method === 'tools/call'),
      { structuredContent: { progress: { position: 31 } } }
    );
    await retry;
    expect(f.node('progress-status').textContent).toContain('0:31');
  });

  it('reviews immutable drafts and serializes repeated cancellation without an approval', async () => {
    const f = fixture();
    await f.reply(f.sent[0], {});
    await f.notify({
      structuredContent: {
        draft: {
          id: 'draft-1',
          kind: 'lesson',
          target_id: 'lesson-a',
          base_revision: 3,
          payload: { transcript: '<b>synthetic draft</b>' },
          status: 'prepared'
        }
      },
      _meta: { approval_token: 'private-approval' }
    });
    expect(f.node('draft-preview').textContent).toContain('<b>synthetic draft</b>');
    expect(f.node('draft-preview').textContent).not.toContain('private-approval');
    const click = f.node('cancel').onclick!();
    const repeat = f.node('cancel').onclick!();
    const calls = f.sent.filter(
      (m) => m.method === 'tools/call' && m.params.name === 'pcn_cancel_draft'
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].params.arguments).toMatchObject({ id: 'draft-1' });
    await f.reply(calls[0], { structuredContent: { draft: { status: 'canceled' } } });
    await click;
    await repeat;
    expect(f.node('draft-review').hidden).toBe(true);
    expect(f.sent.some((m) => m.params?.name === 'pcn_approve_draft')).toBe(false);
  });

  it('discards a lesson read that arrives after navigation', async () => {
    const f = fixture();
    await f.reply(f.sent[0], {});
    const browse = f.sent.find((m) => m.params?.name === 'pcn_browse')!;
    await f.reply(browse, {
      structuredContent: {
        videos: [
          { id: 'a', title: 'A' },
          { id: 'b', title: 'B' }
        ]
      }
    });
    const buttons = f.node('catalog').children;
    const first = buttons[0].onclick!();
    await Promise.resolve();
    await Promise.resolve();
    const readA = f.sent.findLast((m) => m.params?.name === 'pcn_lesson')!;
    const second = buttons[1].onclick!();
    await Promise.resolve();
    await Promise.resolve();
    const readB = f.sent.findLast((m) => m.params?.name === 'pcn_lesson')!;
    await f.reply(readB, {
      structuredContent: { ...lesson, video: { ...lesson.video, id: 'b', title: 'B' } }
    });
    await f.reply(
      f.sent.findLast((m) => m.method === 'ui/update-model-context'),
      {}
    );
    await f.reply(readA, {
      structuredContent: { ...lesson, video: { ...lesson.video, id: 'a', title: 'A' } }
    });
    await first;
    await second;
    expect(f.node('lesson-title').textContent).toBe('B');
  });
  it.each(['draft', 'catalog'])(
    'clears tenant A lesson before rendering tenant B %s',
    async (kind) => {
      const f = fixture();
      await f.reply(f.sent[0], {});
      await f.notify({ structuredContent: { ...lesson, network_slug: 'tenant-a' } });
      await f.reply(
        f.sent.findLast((m) => m.method === 'ui/update-model-context'),
        {}
      );
      f.node('video').currentSrc = 'https://stream.example/tenant-a-signed';
      f.node('video').currentTime = 42;
      f.node('video').paused = false;
      const prior = f.sent.length;
      const value =
        kind === 'draft'
          ? {
              network_slug: 'tenant-b',
              draft: {
                id: 'b-draft',
                kind: 'lesson',
                target_id: 'b-lesson',
                payload: { outcome: 'Tenant B synthetic draft' },
                status: 'prepared'
              }
            }
          : {
              network_slug: 'tenant-b',
              videos: [{ id: 'b-lesson', title: 'Tenant B synthetic lesson' }]
            };
      await f.notify({ structuredContent: value, _meta: { approval_token: 'b-token' } });
      expect(f.node('network').value).toBe('tenant-b');
      expect(f.node('lesson-view').hidden).toBe(true);
      expect(f.node('video').paused).toBe(true);
      expect(f.node('video').currentSrc).toBe('');
      expect(
        f.sent.slice(prior).find((m) => m.method === 'ui/update-model-context')?.params.content
      ).toEqual([]);
      await f.node('save-position').onclick!();
      expect(f.sent.slice(prior).filter((m) => m.params?.name === 'pcn_progress')).toEqual([]);
      if (kind === 'catalog')
        expect(f.node('catalog').children[0].children[0].textContent).toContain('Tenant B');
    }
  );
});
