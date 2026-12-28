import Link from "next/link";
export default function NotFound() { return <div className="mx-auto max-w-md py-24 text-center"><h1 className="text-lg font-semibold">Page not found</h1><p className="mt-1 text-sub">It may have been deleted, or it belongs to another brand.</p><Link className="btn btn-primary mt-4" href="/overview">Go to Overview</Link></div>; }
