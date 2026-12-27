interface LockedPackage {
  Package?: string;
  Source?: string;
  Repository?: string;
}

/**
 * osv-scanner checks only the packages of an renv.lock whose repository is called "CRAN". A mirror
 * has another name there, such as "RSPM" or its address: those packages are skipped, and the scan
 * still passes. This gives them the name it looks for, and lists those that are really from
 * somewhere else, because the advisories for CRAN say nothing about them.
 */
export function prepareRenvLock(text: string): { text: string; unchecked: string[] } {
  let lock: { Packages?: Record<string, LockedPackage> } | null;
  try {
    lock = JSON.parse(text) as typeof lock;
  } catch {
    lock = null;
  }
  if (!lock?.Packages || typeof lock.Packages !== 'object') {
    throw new Error(
      'renv.lock could not be read. Create it again with renv::snapshot() in the R console.',
    );
  }
  const fromCran = ([, { Source }]: [string, LockedPackage]) =>
    Source === undefined || Source === 'Repository' || Source === 'CRAN';
  const packages = Object.entries(lock.Packages);
  return {
    text: JSON.stringify({
      ...lock,
      Packages: Object.fromEntries(
        packages.filter(fromCran).map(([name, entry]) => [name, { ...entry, Repository: 'CRAN' }]),
      ),
    }),
    unchecked: packages.filter((entry) => !fromCran(entry)).map(([name]) => name),
  };
}
