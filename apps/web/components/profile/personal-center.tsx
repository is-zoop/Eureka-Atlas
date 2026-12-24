"use client";

import { useState } from "react";
import type { AuthUser } from "@flarex/types";
import { KeyRound, UserRound } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PersonalSettings } from "./personal-settings";
import { PersonalCredentialPanel } from "./personal-credential";

const navTriggerClass =
  "relative flex h-auto w-full cursor-pointer items-center justify-start gap-2.5 rounded-[6px] border border-transparent px-2.5 py-2 text-left text-sm font-normal text-[var(--ea-ink-secondary)] shadow-none transition-colors hover:border-[var(--ea-border-subtle)] hover:bg-[var(--ea-bg-hover)] hover:text-[var(--ea-ink-primary)] data-[state=active]:border-[#c5daf7] data-[state=active]:bg-[var(--ea-nav-active-bg)] data-[state=active]:font-medium data-[state=active]:text-[var(--ea-nav-active-fg)] data-[state=active]:shadow-none data-[state=active]:before:absolute data-[state=active]:before:left-0 data-[state=active]:before:top-1.5 data-[state=active]:before:bottom-1.5 data-[state=active]:before:w-[3px] data-[state=active]:before:rounded-[1px] data-[state=active]:before:bg-[var(--ea-primary)]";

export function PersonalCenter({ user }: { user: AuthUser }) {
  const [tab, setTab] = useState("settings");
  return (
    <main className="flex h-[calc(100dvh-32px)] min-h-0 flex-col overflow-hidden">
      <Tabs
        orientation="vertical"
        value={tab}
        onValueChange={setTab}
        className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[224px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]"
      >
        <Card className="flex min-h-0 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] shadow-none">
          <div className="shrink-0 border-b border-[var(--ea-border-subtle)] px-3.5 py-2.5 text-sm font-medium text-[var(--ea-ink-primary)]">
            个人中心
          </div>
          <TabsList aria-label="个人中心分类" className="flex h-auto w-full flex-col items-stretch gap-1 rounded-none border-0 bg-transparent p-2">
            <TabsTrigger value="settings" className={navTriggerClass}>
              <UserRound className={`size-4 shrink-0 ${tab === "settings" ? "text-[var(--ea-primary)]" : "text-[var(--ea-ink-subtle)]"}`} />
              <span>个人设置</span>
            </TabsTrigger>
            <TabsTrigger value="credentials" className={navTriggerClass}>
              <KeyRound className={`size-4 shrink-0 ${tab === "credentials" ? "text-[var(--ea-primary)]" : "text-[var(--ea-ink-subtle)]"}`} />
              <span>个人凭证</span>
            </TabsTrigger>
          </TabsList>
        </Card>

        <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] shadow-none">
          <TabsContent value="settings" className="shadcn-scrollbar mt-0 min-h-0 flex-1 overflow-y-auto">
            {tab === "settings" && <PersonalSettings key={user.member_no} user={user} />}
          </TabsContent>
          <TabsContent value="credentials" className="shadcn-scrollbar mt-0 min-h-0 flex-1 overflow-y-auto">
            {tab === "credentials" && <PersonalCredentialPanel key={user.member_no} />}
          </TabsContent>
        </Card>
      </Tabs>
    </main>
  );
}
