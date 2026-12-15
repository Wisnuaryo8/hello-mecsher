import { Injectable } from "@nestjs/common";
import {
  CERT_LEVEL_LABEL_DEFAULT,
  DEFAULT_MATCHING,
  DEFAULT_MUST_ONSITE,
  DEFAULT_PARAMS,
  DEFAULT_SAFETY_CHECKLIST,
  DEFAULT_SLA,
  PRIORITY_MATRIX,
  type MatchingParams,
  type SlaTable,
} from "@mecsher/domain";
import { PrismaService } from "./prisma.service";

export type Params = typeof DEFAULT_PARAMS;
export type ChecklistTemplate = { version: number; items: { id: string; label: string }[] };
export type ListItem = { id: string; label: string };

const DEFAULTS: Record<string, unknown> = {
  demo_time_scale: 1,
  priority_matrix: PRIORITY_MATRIX,
  sla_table: DEFAULT_SLA,
  matching: DEFAULT_MATCHING,
  params: DEFAULT_PARAMS,
  must_onsite_list: DEFAULT_MUST_ONSITE,
  safety_checklist: { version: 1, items: DEFAULT_SAFETY_CHECKLIST },
  cert_levels: CERT_LEVEL_LABEL_DEFAULT,
};

/** Parameter yang dapat dikonfigurasi (DRD Bagian 20), disimpan di tabel system_settings. */
@Injectable()
export class SettingsService {
  private cache = new Map<string, unknown>();

  constructor(private readonly prisma: PrismaService) {}

  async get<T>(key: string): Promise<T> {
    if (this.cache.has(key)) return this.cache.get(key) as T;
    const row = await this.prisma.systemSetting.findUnique({ where: { key } });
    const value = (row?.value ?? DEFAULTS[key]) as T;
    this.cache.set(key, value);
    return value;
  }

  async set(key: string, value: unknown) {
    await this.prisma.systemSetting.upsert({
      where: { key },
      create: { key, value: value as object },
      update: { value: value as object },
    });
    this.cache.set(key, value);
  }

  clearCache() {
    this.cache.clear();
  }

  async all() {
    const keys = Object.keys(DEFAULTS);
    const entries = await Promise.all(keys.map(async (k) => [k, await this.get(k)] as const));
    return Object.fromEntries(entries);
  }

  timeScale = async () => Math.max(1, Number(await this.get<number>("demo_time_scale")) || 1);
  slaTable = () => this.get<SlaTable>("sla_table");
  matching = () => this.get<MatchingParams>("matching");
  params = () => this.get<Params>("params");
  mustOnsite = () => this.get<ListItem[]>("must_onsite_list");
  checklist = () => this.get<ChecklistTemplate>("safety_checklist");
  certLevels = () => this.get<Record<string, string>>("cert_levels");
  priorityMatrix = () => this.get<typeof PRIORITY_MATRIX>("priority_matrix");

  /** Durasi nyata (ms) dari durasi demo dalam menit, sesuai faktor waktu demo. */
  async scaledMs(minutes: number) {
    return (minutes * 60_000) / (await this.timeScale());
  }
}
