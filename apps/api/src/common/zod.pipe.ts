import { PipeTransform } from "@nestjs/common";
import type { ZodTypeAny, z } from "zod";
import { badRequest } from "./problem";

/** Validasi body request dengan skema Zod dari @mecsher/domain. */
export class ZodPipe<S extends ZodTypeAny> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value ?? {});
    if (result.success) return result.data as z.infer<S>;
    const errors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_";
      if (!errors[key]) errors[key] = issue.message;
    }
    throw badRequest(Object.values(errors)[0] ?? "Data tidak valid.", errors);
  }
}

export const zbody = <S extends ZodTypeAny>(schema: S) => new ZodPipe(schema);
