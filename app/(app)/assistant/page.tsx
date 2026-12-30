import { Chat } from "@/components/chat";
import { PageHead } from "@/components/ui";
import { aiReady } from "@/lib/ai/client";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Ask the analyst" };
export default async function Assistant({ searchParams }: { searchParams: SP }) { const { brand, sp } = await pageContext(searchParams); return <><PageHead title="Ask the analyst" sub="Ask about your own numbers. It reads your data but can never change a campaign." /><Chat key={brand.id} brandId={brand.id} ai={aiReady()} ask={sp.ask} /></>; }
