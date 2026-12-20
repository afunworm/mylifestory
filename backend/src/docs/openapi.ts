/** The OpenAPI 3.1 description at /api/openapi.json. Hand-written: add every public endpoint here in the same change as api.md. */
export function openapi(base: string, site: string, version: string) {
  const err = { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  const session = { description: 'Signed in', content: { 'application/json': { schema: { $ref: '#/components/schemas/Session' } } } };
  const creds = { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Credentials' } } } };
  return {
    openapi: '3.1.0',
    info: { title: `${site} API`, version, description: `The ${site} API. The full guide is at ${base}/docs.` },
    servers: [{ url: `${base}/api` }],
    components: {
      securitySchemes: { session: { type: 'http', scheme: 'bearer', description: 'The token from /auth/login' } },
      schemas: {
        Error: { type: 'object', properties: { statusCode: { type: 'integer' }, message: { type: 'string' } } },
        User: { type: 'object', properties: { id: { type: 'integer' }, username: { type: 'string' }, displayName: { type: 'string' }, role: { enum: ['admin', 'user'] }, createdAt: { type: 'string', format: 'date-time' } } },
        Credentials: { type: 'object', required: ['username', 'password'], properties: { username: { type: 'string' }, password: { type: 'string', minLength: 10 } } },
        Session: { type: 'object', properties: { token: { type: 'string' }, user: { $ref: '#/components/schemas/User' } } },
      },
    },
    paths: {
      '/auth/status': { get: { summary: 'Version, site name and who is signed in', responses: { 200: { description: 'Status' } } } },
      '/auth/login': { post: { summary: 'Sign in', requestBody: creds, responses: { 201: session, 401: err } } },
      '/auth/me': { get: { summary: 'The signed-in account', security: [{ session: [] }], responses: { 200: { description: 'The account', content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } } }, 401: err } } },
    },
  };
}
