import { z } from "zod";
const str = z.string().min(1).max(256);
const dict = <T extends z.ZodType>(v: T) => z.record(str, v);
const props = z
  .strictObject({
    description: z.string().nullable(),
    format: z.number(),
    unsPath: z.string(),
    scale: z.unknown(),
    scaleReadFunction: z.string(),
    scaleWriteFunction: z.string(),
    daq: z
      .strictObject({
        enabled: z.boolean(),
        changed: z.boolean(),
        interval: z.number(),
        restored: z.literal(false),
      })
      .partial(),
  })
  .partial();
export const association = z.strictObject({
  schemaVersion: z.literal(2),
  symbols: z.array(str).min(1),
  defaultSymbol: str,
  defaultFaceplate: str,
  symbolMembers: z.array(str),
  faceplateMembers: z.array(str),
  access: dict(z.enum(["read", "write"])),
});
export const objectManifest = z.strictObject({
  schemaVersion: z.literal(2),
  instances: z.array(
    z.strictObject({
      instanceId: str,
      prefix: str,
      modelId: str,
      modelVersion: str,
      deviceId: str,
      label: str,
      description: z.string().max(256),
      symbolType: str,
      faceplateType: str,
      members: dict(z.strictObject({ tagId: str, dataType: str, access: z.enum(["read", "write"]) })),
    }),
  ),
});
export type ObjectManifest = z.infer<typeof objectManifest>;
export const model = z.looseObject({
  name: str,
  version: str,
  rootType: str,
  components: association.optional(),
  types: dict(dict(str)),
  profiles: dict(z.array(str)).optional(),
  memberDefaults: dict(props).optional(),
  defaults: props.optional(),
  namingTemplate: z.string().optional(),
});
export const instance = z.looseObject({
  instanceId: z.uuid().optional(),
  label: str.optional(),
  description: str.optional(),
  deviceId: str,
  tagPrefix: str,
  adsSymbol: str,
  valueKind: z.enum(["primitive", "structure"]).optional(),
  model: str.optional(),
  plcType: str.optional(),
  profile: z.string().optional(),
  namingTemplate: z.string().optional(),
  memberOverrides: dict(props).optional(),
  memberPaths: z.array(str).optional(),
  array: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("scalar") }),
    z.object({ mode: z.literal("element"), indices: z.array(z.int()) }),
    z.object({
      mode: z.literal("range"),
      dimensions: z.array(z.object({ start: z.int(), end: z.int(), step: z.int().optional() })),
    }),
  ]),
});
export const device = z.looseObject({
  id: str,
  name: str,
  type: str,
  enabled: z.boolean(),
  property: z.looseObject({
    address: z.string().nullable().optional(),
    router: z.string().nullable().optional(),
    port: z.union([z.number(), z.string()]).nullable().optional(),
  }),
  tags: dict(
    z.looseObject({
      name: str,
      id: str,
      address: z.string().optional(),
      type: str,
      daq: z.looseObject({ restored: z.boolean().optional() }).nullable().optional(),
    }),
  ),
});
export const profile = z.object({
  version: z.literal(1),
  bindings: dict(str).refine(
    (v) => Object.keys(v).length > 0 && Object.keys(v).length <= 128,
    "Profile 需要 1 至 128 个参数",
  ),
});
export const project = z.object({
  name: str,
  instances: z.array(instance).max(20000).default([]),
  devices: z.array(device).default([]),
  binding: profile.optional(),
});
export type Project = z.infer<typeof project>;
export type Model = z.infer<typeof model>;
export type Instance = z.infer<typeof instance>;
export type Device = z.infer<typeof device>;
export type Tag = Device["tags"][string];
export type Profile = z.infer<typeof profile>;
