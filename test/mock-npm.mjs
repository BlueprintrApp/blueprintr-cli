// Loaded into the CLI with --import: npm and OSV answer from here, and nothing reaches the network.
// BLUEPRINTR_TEST_DOWN names a host that does not answer.
const releases = {
  mkdirp: ['0.5.1', '0.5.6', '3.0.1'],
  ms: ['2.0.0', '2.1.3'],
  '@acme/ui': ['1.0.0'],
};
const advisory = {
  id: 'GHSA-xvch-5gv4-984h',
  summary: 'Prototype\u001b[31m Pollution in minimist',
  database_specific: { severity: 'CRITICAL' },
  affected: [
    {
      package: { name: 'minimist', ecosystem: 'npm' },
      ranges: [{ events: [{ introduced: '0' }, { fixed: '0.2.4' }] }],
    },
  ],
};

globalThis.fetch = async (input, { method = 'GET', body } = {}) => {
  const { hostname, pathname } = new URL(String(input));
  if (process.env.BLUEPRINTR_TEST_DOWN === hostname) return new Response('', { status: 500 });
  if (hostname === 'api.osv.dev') {
    if (pathname.startsWith('/v1/vulns/')) return Response.json(advisory);
    return Response.json({
      results: JSON.parse(body).queries.map(({ package: { name } }) =>
        name === 'minimist' ? { vulns: [{ id: advisory.id }] } : {},
      ),
    });
  }
  if (hostname !== 'registry.npmjs.org') throw new Error(`Unexpected request: ${hostname}`);
  const name = decodeURIComponent(pathname.slice(1));
  // A private package must not be named to anybody.
  if (name.startsWith('@secret/')) throw new Error(`A private name was sent: ${name}`);
  const versions = releases[name];
  if (!versions) return new Response('', { status: 404 });
  if (method === 'HEAD') return new Response(null);
  return Response.json({
    name,
    'dist-tags': { latest: versions.at(-1) },
    versions: Object.fromEntries(
      versions.map((version) => [
        version,
        { version, repository: { url: `git+https://github.com/example/${name}.git` } },
      ]),
    ),
  });
};
