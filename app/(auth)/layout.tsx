import { Mark } from "@/components/shell";
export default function Auth({ children }: { children: React.ReactNode }) { return <main className="grid min-h-dvh place-items-center px-4 py-10"><div className="w-full max-w-sm"><div className="mb-6 flex items-center gap-2.5 text-lg font-semibold"><Mark size={26} />Growth OS</div>{children}</div></main>; }
