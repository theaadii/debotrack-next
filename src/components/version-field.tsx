"use client";

import { useState } from "react";

/**
 * The fingerprint of what the form started from (server/version.ts). Held from the moment the form opens: if the page
 * refreshes underneath, the inputs keep what they showed, so this must too.
 */
export function VersionField({ value }: { value: string }) {
  const [version] = useState(value);
  return <input type="hidden" name="version" value={version} readOnly />;
}
