import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms of Use & Competition Rules" };

import { TermsContent } from "@/components/legal/terms-content";
export default function TermsPage() { return <div className="page-section shell narrow"><TermsContent /></div>; }
