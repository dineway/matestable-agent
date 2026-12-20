import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import ts from 'typescript';

const spec = JSON.parse(await readFile('packages/matie-server/docs/openapi.json', 'utf8'));
const text = await readFile('packages/matie-server/src/personal/http.ts', 'utf8');
const source = ts.createSourceFile('http.ts', text, ts.ScriptTarget.Latest, true);
const paths = new Set();
function visit(node) {
 if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken && ts.isIdentifier(node.left) && node.left.text === 'path' && ts.isStringLiteral(node.right)) paths.add('/' + node.right.text);
 ts.forEachChild(node, visit);
}
visit(source);
for (const path of paths) assert.ok(spec.paths[path], `Document the actual HTTP path ${path}`);
for (const path of ['/travel/media/{rewardId}', '/travel/rewards/{rewardId}/retry', '/travel/trips/{tripId}', '/travel/trips/{tripId}/diary']) assert.ok(spec.paths[path], `Document the parameterized path ${path}`);
const ids = new Set();
for (const [path, methods] of Object.entries(spec.paths)) for (const [method, operation] of Object.entries(methods)) {
 assert.ok(operation.operationId && !ids.has(operation.operationId), `Use a unique operationId for ${method} ${path}`); ids.add(operation.operationId);
 assert.ok(operation['x-matie-access'], `Document access for ${method} ${path}`);
 if (method === 'post') assert.ok(operation['x-matie-max-body-bytes'] > 0, `Document the body limit for ${path}`);
}
function references(value) {
 if (!value || typeof value !== 'object') return;
 if (typeof value.$ref === 'string' && value.$ref.startsWith('#/')) {
  const target = value.$ref.slice(2).split('/').reduce((object, key) => object?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], spec);
  assert.ok(target, `Unresolved OpenAPI reference ${value.$ref}`);
 }
 for (const child of Object.values(value)) references(child);
}
references(spec);
const mcp = JSON.parse(await readFile('packages/matie-server/docs/mcp-tools.json', 'utf8'));
for (const service of [mcp.personal, mcp.content]) for (const tool of service.tools) {
 assert.equal(tool.inputSchema.type, 'object', `${tool.name} requires object inputs`);
 assert.equal(tool.outputSchema.type, 'object', `${tool.name} requires a published result schema`);
}
console.log(`API inventory: ${Object.keys(spec.paths).length} HTTP paths, ${ids.size} operations, ${mcp.personal.tools.length} private and ${mcp.content.tools.length} public MCP tools; access, limits and schema references verified.`);
