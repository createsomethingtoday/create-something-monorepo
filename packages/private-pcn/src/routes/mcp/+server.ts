export { mcpPost as POST } from '$lib/server/chatgpt-mcp';
export const GET = () => new Response(null, { status: 405, headers: { Allow: 'POST' } });
