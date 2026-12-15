import { Suspense } from "react";
import { CasePage } from "@/components/case/CasePage";

export default function Page() {
  return (
    <Suspense>
      <CasePage area="mekanik" />
    </Suspense>
  );
}
