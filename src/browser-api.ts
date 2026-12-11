export type FramebenchGlobal = typeof globalThis & {
  FramebenchInstance?: boolean;
  browser?: typeof chrome;
  chrome?: typeof chrome;
};

export const extensionGlobal = globalThis as FramebenchGlobal;

export const api = (extensionGlobal.browser || extensionGlobal.chrome) as typeof chrome;
