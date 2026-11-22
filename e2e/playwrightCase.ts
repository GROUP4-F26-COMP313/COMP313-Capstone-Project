import { test as base } from "@playwright/test";

// Per-test cleanup and fake timers for specs that boot an in-process app.
type Hook = () => unknown;

export type TestContext = {
  after: (hook: Hook) => void;
  mock: {
    timers: {
      enable: (options?: { apis?: string[] }) => void;
      tick: (ms: number) => void;
    };
  };
  test: (name: string, fn: (ctx: { t: TestContext }) => unknown) => Promise<void>;
};

type Scheduled = { id: object; due: number; order: number; run: () => void };

let installed = false;
let clock = 0;
let order = 0;
let scheduled: Scheduled[] = [];
let originalSet: typeof setTimeout;
let originalClear: typeof clearTimeout;

const fakeTimers = {
  enable(options?: { apis?: string[] }) {
    if (options?.apis && !options.apis.includes("setTimeout")) return;
    if (installed) return;
    installed = true;
    clock = 0;
    order = 0;
    scheduled = [];
    originalSet = globalThis.setTimeout;
    originalClear = globalThis.clearTimeout;
    globalThis.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      const id = {
        unref() { return id; },
        ref() { return id; },
        hasRef() { return false; },
        refresh() { return id; },
      };
      scheduled.push({
        id,
        due: clock + (ms ?? 0),
        order: order++,
        run: () => {
          if (typeof fn === "function") fn(...args);
        },
      });
      return id as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((id?: ReturnType<typeof setTimeout>) => {
      scheduled = scheduled.filter((item) => item.id !== id);
    }) as typeof clearTimeout;
  },
  tick(ms: number) {
    if (!installed) throw new Error("Timers are not mocked");
    clock += ms;
    for (;;) {
      let next = -1;
      for (let index = 0; index < scheduled.length; index += 1) {
        const candidate = scheduled[index];
        const current = next < 0 ? undefined : scheduled[next];
        if (candidate.due <= clock && (!current || candidate.due < current.due || (candidate.due === current.due && candidate.order < current.order))) {
          next = index;
        }
      }
      if (next < 0) break;
      const [item] = scheduled.splice(next, 1);
      item.run();
    }
  },
};

function restoreTimers() {
  if (!installed) return;
  globalThis.setTimeout = originalSet;
  globalThis.clearTimeout = originalClear;
  installed = false;
  scheduled = [];
  clock = 0;
}

async function finish(hooks: Hook[]) {
  const errors: unknown[] = [];
  for (const hook of [...hooks].reverse()) {
    try {
      await hook();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
}

function createContext(hooks: Hook[]): TestContext {
  return {
    after(hook) {
      hooks.push(hook);
    },
    mock: { timers: fakeTimers },
    test(name, fn) {
      return base.step(name, async () => {
        const nested: Hook[] = [];
        try {
          await fn({ t: createContext(nested) });
        } finally {
          await finish(nested);
        }
      });
    },
  };
}

const test = base.extend<{ t: TestContext }>({
  t: async ({}, use) => {
    const hooks: Hook[] = [];
    try {
      await use(createContext(hooks));
    } finally {
      try {
        await finish(hooks);
      } finally {
        restoreTimers();
      }
    }
  },
});

export { test };
export default test;
