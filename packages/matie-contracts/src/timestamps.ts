import { z } from "zod";

// Earlier Taste releases accepted minute precision; signed archives retain those exact strings.
export const tasteTimestampSchema = z.union([
 z.iso.datetime(),
 z.string().regex(z.regexes.datetime({ precision: -1 })),
]);
