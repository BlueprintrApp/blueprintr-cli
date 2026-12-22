import { npmEcosystem } from './npm/adapter.js';
import type { AnyInstallerAdapter } from './types.js';

const ecosystems = new Map<string, AnyInstallerAdapter>([
  [npmEcosystem.id, npmEcosystem as unknown as AnyInstallerAdapter],
]);

export function resolveEcosystem(id = 'npm'): AnyInstallerAdapter {
  const ecosystem = ecosystems.get(String(id).toLowerCase());
  if (!ecosystem) {
    throw new Error(
      `Unsupported ecosystem "${id}". Available ecosystems: ${[...ecosystems.keys()].join(', ')}.`,
    );
  }
  return ecosystem;
}

export function listEcosystems(): AnyInstallerAdapter[] {
  return [...ecosystems.values()];
}
