"use client";
import { useRef } from "react";
import { CommsPanel } from "./CommsPanel";
import { DisclosureLogPanel, type DisclosureLogHandle } from "./DisclosureLogPanel";

interface DepartmentOption {
  id: string;
  label: string;
}

/**
 * Composes the comms panel and the disclosure log so a sent message
 * immediately refreshes the visible audit trace.
 */
export function CommsSection({
  sessionId,
  departments,
}: {
  sessionId: string;
  departments: DepartmentOption[];
}) {
  const logRef = useRef<DisclosureLogHandle>(null);

  return (
    <div className="space-y-6">
      <CommsPanel
        sessionId={sessionId}
        departments={departments}
        onMessageSent={() => logRef.current?.refresh()}
      />
      <DisclosureLogPanel ref={logRef} sessionId={sessionId} />
    </div>
  );
}
