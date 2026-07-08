// ─── Types matching gossip.v1 protobuf ─────────────────────────────────

export enum SectionKind {
  PAGE    = 1,
  MENU    = 2,
  ARTICLE = 3,
  WIDGET  = 4,
  FORM    = 5,
}

export enum MenuPlacement {
  TOP    = 1,
  LEFT   = 2,
  RIGHT  = 3,
  FOOTER = 4,
}

export enum ObjectType {
  IMAGE       = 1,
  TEXT_BLOCK  = 2,
  HTML        = 3,
  FILE        = 4,
  LINK        = 5,
  SECTION_REF = 6,
}

export interface Section {
  id: string;
  parent_id: string;
  slug: string;
  title: string;
  kind: SectionKind;
  sort_order: number;
  enabled: boolean;
  attributes: Record<string, string>;
  menu_placement?: MenuPlacement;
  created_at: string;
  updated_at: string;
}

export interface SectionObject {
  id: string;
  section_id: string;
  object_key: string;
  type: ObjectType;
  name: string;
  content_type: string;
  size_bytes: number;
  sort_order: number;
  enabled: boolean;
  attributes: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface Inquiry {
  id: string;
  section_id: string;
  name: string;
  email: string;
  subject: string;
  body: string;
  fields: Record<string, string>;
  read: boolean;
  created_at: string;
}

export interface WidgetSection {
  section: Section;
  objects: SectionObject[];
}

export interface TreeNode {
  section: Section;
  children?: TreeNode[];
}

export interface SiteTree {
  roots: TreeNode[];
}

export interface SectionResponse {
  section: Section;
  full_path: string;
  objects: SectionObject[];
  children: Section[];
  menus: Section[];
  menu_items: Record<string, SectionObject[]>;
  widgets: WidgetSection[];
  referenced_sections: Record<string, Section>;
}

// ─── API Request/Response types ───────────────────────────────────────

export interface AuthCodeRequest {
  login: string;
  password: string;
}

export interface AuthCodeResponse {
  ok: boolean;
  message: string;
}

export interface AuthVerifyRequest {
  login: string;
  code: string;
}

export interface AuthVerifyResponse {
  token: string;
  expires: number;
}

export interface CreateSectionRequest {
  parent_id?: string;
  slug: string;
  title: string;
  kind: SectionKind;
  enabled: boolean;
  attributes?: Record<string, string>;
  menu_placement?: MenuPlacement;
}

export interface InquirySubmission {
  section_id: string;
  name: string;
  email: string;
  subject: string;
  body: string;
  fields?: Record<string, string>;
}
