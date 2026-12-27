// Loaded into the CLI with --import: crates.io answers from here, and nothing reaches the network.
globalThis.fetch = async (input) => {
  const { hostname, pathname } = new URL(String(input));
  if (hostname !== 'crates.io') throw new Error(`Unexpected registry request: ${hostname}`);
  if (pathname !== '/api/v1/crates/serde') return new Response('not found', { status: 404 });
  return Response.json({
    crate: {
      name: 'serde',
      max_stable_version: '1.0.230',
      description: 'A serialization\u001b[31m framework',
      homepage: 'https://serde.rs',
      repository: null,
    },
    versions: [
      { num: '1.0.230', license: 'MIT OR Apache-2.0', created_at: '2026-01-02T03:04:05Z' },
    ],
  });
};
