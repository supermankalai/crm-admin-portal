"use client";

import { gymBase } from "@/lib/gym-url";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, Search, Unplug } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { disconnectMetaAction, lookAgainDatasetsAction, refreshMetaSpendAction, saveMetaConnectionAction, setMetaDatasetAction } from "../actions";

/** Client buttons for the Meta ads tab (docs/MARKETING_META.md, Screens). */

export function RefreshSpendButton({ gymSlug }: { gymSlug: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await refreshMetaSpendAction(gymSlug, {});
          if (!r.ok) return void toast.error(r.error);
          toast.success("Ad spend refreshed.");
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />} Refresh now
    </Button>
  );
}

export function DisconnectButton({ gymSlug, pageName }: { gymSlug: string; pageName: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button size="sm" variant="outline" onClick={open}>
          <Unplug aria-hidden /> Disconnect
        </Button>
      )}
      title="Disconnect Facebook & Instagram?"
      description={`New leads from ${pageName}'s lead ads stop arriving, and stages stop going to Meta. Leads already here stay.`}
      confirmLabel="Disconnect"
      destructive
      onConfirm={async () => {
        const r = await disconnectMetaAction(gymSlug, {});
        if (!r.ok) {
          toast.error(r.error);
          return false;
        }
        toast.success("Disconnected.");
        router.refresh();
        return true;
      }}
    />
  );
}

/** "Look again" for datasets made after connecting, then choose one. */
export function DatasetPicker({ gymSlug }: { gymSlug: string }) {
  const router = useRouter();
  const [choices, setChoices] = useState<{ id: string; name: string }[] | null>(null);
  const [picked, setPicked] = useState("");
  const [pending, start] = useTransition();
  if (!choices) {
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await lookAgainDatasetsAction(gymSlug, {});
            if (!r.ok) return void toast.error(r.error);
            if (!r.data.length) return void toast.info("No datasets yet. Create one in Meta Events Manager, then look again.");
            setChoices(r.data);
            setPicked(r.data[0].id);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />} Look for datasets
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1">
        <Label htmlFor="dataset">Dataset</Label>
        <NativeSelect id="dataset" value={picked} onChange={(e) => setPicked(e.target.value)}>
          {choices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Button
        size="sm"
        disabled={pending || !picked}
        onClick={() =>
          start(async () => {
            const r = await setMetaDatasetAction(gymSlug, { datasetId: picked });
            if (!r.ok) return void toast.error(r.error);
            toast.success("Lead stages will go to this dataset.");
            setChoices(null);
            router.refresh();
          })
        }
      >
        Use this dataset
      </Button>
    </div>
  );
}

type Choices = {
  pages: { id: string; name: string; instagramUsername: string | null }[];
  adAccounts: { id: string; name: string; currency: string }[];
  datasets: { id: string; name: string }[];
};

/** The confirm step: which Page, ad account and dataset this gym uses. */
export function ConfirmConnectionForm({ gymSlug, choices, gymCurrency }: { gymSlug: string; choices: Choices; gymCurrency: string }) {
  const router = useRouter();
  const [pageId, setPageId] = useState(choices.pages[0]?.id ?? "");
  const [adAccountId, setAdAccountId] = useState(choices.adAccounts[0]?.id ?? "");
  const [datasetId, setDatasetId] = useState(choices.datasets[0]?.id ?? "");
  const [pending, start] = useTransition();
  const account = choices.adAccounts.find((a) => a.id === adAccountId);
  const page = choices.pages.find((p) => p.id === pageId);

  return (
    <form
      className="grid max-w-xl gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveMetaConnectionAction(gymSlug, { pageId, adAccountId: adAccountId || null, datasetId: adAccountId && datasetId ? datasetId : null });
          if (!r.ok) return void toast.error(r.error);
          toast.success("Connected. New lead-ad leads will arrive on your board.");
          router.push(`${gymBase(gymSlug)}/marketing/meta`);
          router.refresh();
        });
      }}
    >
      <div className="grid gap-1">
        <Label htmlFor="page">Facebook Page</Label>
        <NativeSelect id="page" value={pageId} onChange={(e) => setPageId(e.target.value)} required>
          {choices.pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
        <p className="text-xs text-muted-foreground">{page?.instagramUsername ? `Instagram @${page.instagramUsername} comes with it.` : "No Instagram account is linked to this Page."}</p>
      </div>
      <div className="grid gap-1">
        <Label htmlFor="ad-account">Ad account (for ad spend)</Label>
        <NativeSelect id="ad-account" value={adAccountId} onChange={(e) => setAdAccountId(e.target.value)}>
          {choices.adAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
          <option value="">Don&apos;t track ad spend</option>
        </NativeSelect>
        {account && account.currency !== gymCurrency && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            This account bills in {account.currency}; your gym uses {gymCurrency}. Spend is shown in {account.currency} and isn&apos;t compared with revenue.
          </p>
        )}
      </div>
      <div className="grid gap-1">
        <Label htmlFor="dataset-choice">Dataset (where lead stages go, so Meta finds people who join)</Label>
        <NativeSelect id="dataset-choice" value={datasetId} onChange={(e) => setDatasetId(e.target.value)} disabled={!adAccountId}>
          {choices.datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
          <option value="">Choose later</option>
        </NativeSelect>
      </div>
      <div>
        <Button type="submit" disabled={pending || !pageId}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} Connect
        </Button>
      </div>
    </form>
  );
}
