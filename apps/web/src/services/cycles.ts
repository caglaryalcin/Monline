import client from "@/lib/client";
import type { Cycle } from "@/types";

export const cyclesService = {
  list: () => client.collection("cycles").getFullList<Cycle>(),
};
