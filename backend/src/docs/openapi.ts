/** The OpenAPI 3.1 description at /api/openapi.json. Hand-written: add every public endpoint here in the same change as api.md. */
export function openapi(base: string, site: string, version: string) {
  const err = { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  const session = { description: 'Signed in', content: { 'application/json': { schema: { $ref: '#/components/schemas/Session' } } } };
  const creds = { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Credentials' } } } };
  const signedIn = [{ session: [] }], readers = [{ session: [] }, { reader: [] }];
  const body = (props: Record<string, unknown>, required: string[] = []) => ({ required: true, content: { 'application/json': { schema: { type: 'object', required, properties: props } } } });
  const text = { type: 'string' }, role = { enum: ['admin', 'editor', 'reader'] };
  const id = [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }];
  const op = (summary: string, security: unknown[], more: object = {}, code = 200) => ({ summary, security, ...more, responses: { [code]: { description: 'Done' }, default: err } });
  return {
    openapi: '3.1.0',
    info: { title: `${site} API`, version, description: `The ${site} API. The full guide is at ${base}/docs.` },
    servers: [{ url: `${base}/api` }],
    components: {
      securitySchemes: {
        session: { type: 'http', scheme: 'bearer', description: 'The token from /auth/login' },
        reader: { type: 'apiKey', in: 'header', name: 'x-reader', description: 'The token from /book/unlock' },
      },
      schemas: {
        Error: { type: 'object', properties: { statusCode: { type: 'integer' }, message: { type: 'string' } } },
        User: { type: 'object', properties: { id: { type: 'integer' }, username: { type: 'string' }, displayName: { type: 'string' }, role: { enum: ['admin', 'editor', 'reader'] }, createdAt: { type: 'string', format: 'date-time' } } },
        Credentials: { type: 'object', required: ['username', 'password'], properties: { username: { type: 'string' }, password: { type: 'string', minLength: 10 } } },
        Session: { type: 'object', properties: { token: { type: 'string' }, user: { $ref: '#/components/schemas/User' } } },
      },
    },
    paths: {
      '/auth/status': { get: { summary: 'Version, site name and who is signed in', responses: { 200: { description: 'Status' } } } },
      '/auth/login': { post: { summary: 'Sign in', requestBody: creds, responses: { 201: session, 401: err } } },
      '/auth/me': { get: { summary: 'The signed-in account', security: [{ session: [] }], responses: { 200: { description: 'The account', content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } } }, 401: err } } },
      '/auth/invite': { post: op('What an invite gives', [], { requestBody: body({ token: text }, ['token']) }, 201) },
      '/auth/join': { post: { summary: 'Make an account with an invite', requestBody: body({ token: text, username: text, password: text }, ['token', 'username', 'password']), responses: { 201: session, default: err } } },
      '/book': { get: op('Details and table of contents', readers) },
      '/book/unlock': { post: op("The book's password for a reader token", [], { requestBody: body({ password: text }, ['password']) }, 201) },
      '/book/chapters/{id}': { get: op("A chapter's text as HTML", readers, { parameters: id }) },
      '/book/events': { get: op('Server-sent events: the revision after every change', readers) },
      '/book/images/{name}': { get: op('A cover or a picture in the text', [], { parameters: [{ name: 'name', in: 'path', required: true, schema: text }] }) },
      '/notes': { get: op('Notes for the assistant (editors and admins)', signedIn), post: op('Add a note with photos', signedIn, { requestBody: body({ text, photos: { type: 'array', maxItems: 12, items: { type: 'object', required: ['data'], properties: { data: { type: 'string', description: 'PNG, JPEG or WebP as base64, up to 750 KB' }, caption: text } } } }) }, 201) },
      '/notes/{id}': { patch: op('Change the text, or whether it is in the book', signedIn, { parameters: id, requestBody: body({ text, used: { type: 'boolean' } }) }), delete: op('Delete a note with its photos', signedIn, { parameters: id }) },
      '/connections': { get: op('Your keys and connected apps', signedIn), post: op('Make a key for the MCP server', signedIn, { requestBody: body({ name: text }) }, 201) },
      '/connections/{id}': { delete: op('Disconnect', signedIn, { parameters: id }) },
      '/people': { get: op('People and open invites (admins)', signedIn) },
      '/people/{id}': { patch: op('Change a role, or turn an account off (admins)', signedIn, { parameters: id, requestBody: body({ role, disabled: { type: 'boolean' } }) }), delete: op('Remove a person (admins)', signedIn, { parameters: id }) },
      '/people/invites': { post: op('Make an invite link (admins)', signedIn, { requestBody: body({ role, note: text }, ['role']) }, 201) },
      '/people/invites/{id}': { delete: op('Withdraw an invite (admins)', signedIn, { parameters: id }) },
      '/admin/book/empty': { post: op('Delete all chapters, covers and book details for good (admins)', signedIn, { requestBody: body({ confirm: { const: 'EMPTY' } }, ['confirm']) }, 201) },
      '/admin/cover-photos': { get: op('Reference photos for covers (admins)', signedIn) },
      '/admin/cover-photos/{kind}': { post: op('Add a reference photo (admins)', signedIn, { parameters: [{ name: 'kind', in: 'path', required: true, schema: { enum: ['book', 'chapter', 'picture'] } }], requestBody: { required: true, content: { 'image/*': { schema: { type: 'string', format: 'binary' } } } } }, 201) },
      '/admin/cover-photos/{id}': { delete: op('Remove a reference photo (admins)', signedIn, { parameters: id }) },
      '/admin/settings': { get: op('Site settings (admins)', signedIn), put: op('Change site settings (admins)', signedIn, { requestBody: body({}) }) },
    },
  };
}
