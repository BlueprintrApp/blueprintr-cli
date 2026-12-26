import path from 'node:path';
import { detectEcosystems } from '@blueprintr/core/detect';
import { ECOSYSTEM_IDS, describeEcosystem, getEcosystem } from '@blueprintr/core/ecosystems';
import type { EcosystemDescriptor } from '@blueprintr/core/ecosystems';
import { createAdapter } from './adapter.js';
import type { AnyInstallerAdapter } from './types.js';

const adapters = new Map<string, AnyInstallerAdapter>();

export function resolveEcosystem(id = 'npm'): AnyInstallerAdapter {
  const { id: key } = getEcosystem(id);
  let adapter = adapters.get(key);
  if (!adapter) {
    adapter = createAdapter(key) as unknown as AnyInstallerAdapter;
    adapters.set(key, adapter);
  }
  return adapter;
}

export function listEcosystems(): EcosystemDescriptor[] {
  return ECOSYSTEM_IDS.map(describeEcosystem);
}

export interface DetectedEcosystems {
  root: string;
  ecosystems: { ecosystem: string; marker: string; manager: string }[];
}

/** The ecosystems of the nearest project folder, or null outside any project. */
export function detectProjectEcosystems(projectRoot?: string): DetectedEcosystems | null {
  return detectEcosystems(path.resolve(projectRoot ?? process.cwd()));
}
