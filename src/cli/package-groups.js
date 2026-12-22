const platformBinaryPattern =
  /^@next\/swc-(?:linux|darwin|win32|freebsd|openbsd|sunos|android|aix|wasm32)-/;

export function groupOptionalPlatformBinaries(packages) {
  const binaries = packages.filter(
    (item) => typeof item?.name === 'string' && platformBinaryPattern.test(item.name),
  );
  return {
    visible: packages.filter((item) => !binaries.includes(item)),
    hidden: binaries.length,
  };
}
