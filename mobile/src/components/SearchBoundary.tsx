import React, { useState } from "react";
import { Button, Notice, Page } from "./ui";
import { MapBoundary } from "../map/MapBoundary";

// A malformed response or an unexpected JS render error should not close navigation.
export function SearchBoundary({children}:{children:React.ReactNode}) {
  const [attempt, setAttempt] = useState(0);
  return <MapBoundary key={attempt} onFail={()=>{}} fallback={
    <Page title="Search unavailable" scroll={false}>
      <Notice text="This view couldn’t load. Your map and saved routes are still available." error />
      <Button title="Try again" onPress={()=>setAttempt(n=>n+1)} />
    </Page>
  }>{children}</MapBoundary>;
}
