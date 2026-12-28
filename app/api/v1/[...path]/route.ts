import { handle } from "@/lib/api/handle";
export const maxDuration = 300;
const h = async (req: Request, { params }: { params: Promise<{ path: string[] }> }) => handle(req, (await params).path);
export { h as GET, h as POST, h as PUT, h as PATCH, h as DELETE };
