docker_compose('compose.yaml', project_name='synthetic-emr-factory', wait=True)

local_resource(
    'service-init',
    cmd='pnpm service:init',
    deps=['tools/init-service-secrets.mjs'],
    labels=['setup'],
)

dc_resource('postgres', resource_deps=['service-init'], labels=['infrastructure'])
dc_resource('otel-collector', labels=['infrastructure'])
dc_resource(
    'jaeger',
    labels=['infrastructure'],
    links=[link('http://127.0.0.1:16686', 'Jaeger traces')],
)

local_resource(
    'infrastructure-ready',
    cmd='node tools/wait-for-local-infrastructure.mjs',
    deps=['tools/wait-for-local-infrastructure.mjs'],
    resource_deps=['postgres', 'otel-collector', 'jaeger'],
    labels=['setup'],
)

local_resource('generator-api',
    cmd='pnpm --filter @synthetic-emr/generator-web build:client',
    serve_cmd=['node', '--import', 'tsx', 'apps/generator-api/src/main.ts'],
    deps=[
        'apps/generator-api/package.json',
        'apps/generator-api/src',
        'apps/generator-web/index.html',
        'apps/generator-web/package.json',
        'apps/generator-web/src',
        'apps/generator-web/vite.config.ts',
        'catalogs',
        'config',
        'package.json',
        'packages',
        'pnpm-lock.yaml',
        'prompts',
        'schemas',
    ],
    ignore=['**/*.test.ts', '**/*.test.tsx', 'apps/generator-web/dist'],
    resource_deps=['service-init', 'infrastructure-ready'],
    allow_parallel=True,
    links=[link('http://127.0.0.1:4310/generation-studio', 'Open Generation Studio')],
    labels=['application'],
    serve_env={'SYNTHETICEMR__ENVIRONMENT': 'Tilt'},
    readiness_probe=probe(
        initial_delay_secs=1,
        period_secs=2,
        failure_threshold=15,
        http_get=http_get_action(host='127.0.0.1', port=4310, path='/health'),
    ),
)

local_resource('generator-worker',
    cmd='',
    serve_cmd=['node', '--import', 'tsx', 'apps/generator-worker/src/main.ts'],
    deps=[
        'apps/generator-cli/package.json',
        'apps/generator-cli/src',
        'apps/generator-worker/package.json',
        'apps/generator-worker/src',
        'catalogs',
        'config',
        'package.json',
        'packages',
        'pnpm-lock.yaml',
        'prompts',
        'schemas',
    ],
    ignore=['**/*.test.ts'],
    resource_deps=['service-init', 'infrastructure-ready'],
    allow_parallel=True,
    labels=['application'],
    serve_env={
        'SYNTHETICEMR__ENVIRONMENT': 'Tilt',
        'SYNTHETICEMR__AI__PROVIDER': 'recorded',
    },
)
