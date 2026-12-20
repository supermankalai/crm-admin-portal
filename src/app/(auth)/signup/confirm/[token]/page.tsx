import type { Metadata } from "next";
import Link from "next/link";
import { Dumbbell } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmEmailButton } from "./confirm-button";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false } };

/** From the "confirm your email" message. Confirming takes a click, so link scanners can't do it. */
export default async function ConfirmTrialEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-6 p-6">
      <Link href="/" className="flex items-center gap-2 font-semibold">
        <Dumbbell className="size-5 text-primary" aria-hidden /> GymPilot
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl">Confirm your email</h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ConfirmEmailButton token={token} />
        </CardContent>
      </Card>
    </main>
  );
}
