import type { WindowsLocalAgentStatus } from '../types/school';

export async function checkWindowsLocalAgentStatus(): Promise<WindowsLocalAgentStatus> {
  return { running: false };
}

export async function triggerWindowsLocalAgentNow(): Promise<boolean> {
  return false;
}
