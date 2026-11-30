import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { paramInt, queryInt } from '../utils/params';
import { invalidateCategoryCaches } from './categoryController';

// Handlers used by the Instantlly-admin portal's Category Manager.
// The portal reads _id / order / isActive, so every node is returned with those aliases
// in addition to the native id / sort_order / is_active fields.

type Row = {
  id: number;
  name: string;
  icon: string | null;
  parent_id: number | null;
  level: number;
  sort_order: number;
  is_active: boolean;
  created_at: Date;
};

const select = {
  id: true, name: true, icon: true, parent_id: true, level: true,
  sort_order: true, is_active: true, created_at: true,
} as const;

const alias = (c: Row) => ({
  ...c,
  _id: String(c.id),
  order: c.sort_order,
  isActive: c.is_active,
  createdAt: c.created_at,
});

type Node = ReturnType<typeof alias> & { children: Node[] };

export async function getCategoryTreeAdminCompat(_req: Request, res: Response): Promise<void> {
  const rows = await prisma.category.findMany({
    select,
    orderBy: [{ level: 'asc' }, { sort_order: 'asc' }, { id: 'asc' }],
  });
  const byId = new Map<number, Node>();
  for (const r of rows) byId.set(r.id, { ...alias(r), children: [] });

  const roots: Node[] = [];
  for (const node of byId.values()) {
    const parent = node.parent_id != null ? byId.get(node.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  res.json({ data: roots });
}

export async function listRootCategoriesCompat(_req: Request, res: Response): Promise<void> {
  const roots = await prisma.category.findMany({
    where: { parent_id: null },
    select,
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });
  const children = await prisma.category.findMany({
    where: { parent_id: { in: roots.map((r) => r.id) } },
    select: { parent_id: true, name: true },
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });
  const subs = new Map<number, string[]>();
  for (const c of children) {
    if (c.parent_id == null) continue;
    subs.set(c.parent_id, [...(subs.get(c.parent_id) ?? []), c.name]);
  }
  res.json({ data: roots.map((r) => ({ ...alias(r), subcategories: subs.get(r.id) ?? [] })) });
}

export async function listCategoryChildrenCompat(req: Request, res: Response): Promise<void> {
  const id = paramInt(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid category id' });
    return;
  }
  const rows = await prisma.category.findMany({
    where: { parent_id: id },
    select,
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });
  res.json({ data: rows.map(alias) });
}

const normalize = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

const similarity = (a: string, b: string): number => {
  if (a === b) return 1;
  const ta = new Set(a.split(' ').filter(Boolean));
  const tb = new Set(b.split(' ').filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  ta.forEach((t) => { if (tb.has(t)) shared++; });
  const jaccard = shared / (ta.size + tb.size - shared);
  const contains = a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a)) ? 0.8 : 0;
  return Math.max(jaccard, contains);
};

export async function checkCategoryDuplicateCompat(req: Request, res: Response): Promise<void> {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const rawParent = req.body?.parent_id;
  const parentId = rawParent === null || rawParent === undefined || rawParent === '' ? null : Number(rawParent);
  if (!name || (parentId !== null && !Number.isInteger(parentId))) {
    res.status(400).json({ error: 'name is required and parent_id must be a valid id' });
    return;
  }

  const siblings = await prisma.category.findMany({ where: { parent_id: parentId }, select });
  const input = normalize(name);
  const matches = siblings
    .map((s) => {
      const n = normalize(s.name);
      const sim = similarity(input, n);
      const matchType =
        s.name === name ? 'exact'
        : s.name.toLowerCase() === name.toLowerCase() ? 'case-insensitive'
        : n === input ? 'normalized-exact'
        : 'similar';
      return { _id: String(s.id), name: s.name, icon: s.icon ?? '', level: s.level, matchType, similarity: Number(sim.toFixed(2)), normalizedName: n };
    })
    .filter((m) => m.matchType !== 'similar' || m.similarity >= 0.6);

  const exactMatch = matches.find((m) => m.matchType !== 'similar') ?? null;
  const similarMatches = matches.filter((m) => m.matchType === 'similar').sort((a, b) => b.similarity - a.similarity).slice(0, 8);
  res.json({
    normalizedInput: input,
    previewName: name,
    isDuplicate: !!exactMatch,
    hasSimilar: similarMatches.length > 0,
    hasWarning: !!exactMatch || similarMatches.length > 0,
    exactMatch,
    similarMatches,
  });
}

export async function listCustomServicesCompat(req: Request, res: Response): Promise<void> {
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  const limit = Math.min(500, Math.max(1, queryInt(req.query.limit, 100)));
  const rows = await prisma.customService.findMany({
    where: status && status !== 'all' ? { status } : {},
    orderBy: { created_at: 'desc' },
    take: limit,
  });
  res.json({
    data: rows.map((r) => ({
      _id: String(r.id),
      id: r.id,
      serviceName: r.service_name,
      userName: r.user_name ?? undefined,
      parentCategory: r.parent_category ?? undefined,
      status: r.status,
      createdAt: r.created_at,
    })),
  });
}

export async function approveCustomServiceCompat(req: Request, res: Response): Promise<void> {
  const id = paramInt(req.params.id);
  const service = Number.isFinite(id) ? await prisma.customService.findUnique({ where: { id } }) : null;
  if (!service) {
    res.status(404).json({ error: 'Custom service request not found' });
    return;
  }

  const approveAs = req.body?.approveAs === 'category' ? 'category' : 'subcategory';
  let parent: { id: number; level: number } | null = null;
  if (approveAs === 'subcategory') {
    const parentId = Number(req.body?.categoryId);
    parent = Number.isInteger(parentId) && parentId > 0
      ? await prisma.category.findUnique({ where: { id: parentId }, select: { id: true, level: true } })
      : null;
    if (!parent) {
      res.status(400).json({ error: 'A valid parent category is required' });
      return;
    }
  }

  const parentId = parent?.id ?? null;
  const exists = await prisma.category.findFirst({
    where: { parent_id: parentId, name: { equals: service.service_name, mode: 'insensitive' } },
    select: { id: true },
  });
  if (!exists) {
    const max = await prisma.category.findFirst({
      where: { parent_id: parentId },
      orderBy: { sort_order: 'desc' },
      select: { sort_order: true },
    });
    await prisma.category.create({
      data: {
        name: service.service_name,
        parent_id: parentId,
        level: parent ? parent.level + 1 : 0,
        sort_order: (max?.sort_order ?? 0) + 1,
      },
    });
    invalidateCategoryCaches();
  }

  await prisma.customService.update({
    where: { id },
    data: {
      status: 'approved',
      approved_as: approveAs,
      approved_category_name: service.service_name,
      approved_at: new Date(),
      approved_by_admin: 'admin',
    },
  });
  res.json({ message: `"${service.service_name}" approved` });
}

export async function rejectCustomServiceCompat(req: Request, res: Response): Promise<void> {
  const id = paramInt(req.params.id);
  const service = Number.isFinite(id) ? await prisma.customService.findUnique({ where: { id } }) : null;
  if (!service) {
    res.status(404).json({ error: 'Custom service request not found' });
    return;
  }
  await prisma.customService.update({ where: { id }, data: { status: 'rejected' } });
  res.json({ message: `"${service.service_name}" rejected` });
}

export async function seedCategoriesCompat(_req: Request, res: Response): Promise<void> {
  const count = await prisma.category.count();
  res.json({ message: `${count} categories already exist; nothing to seed.` });
}

export function uploadCategoryCsvCompat(_req: Request, res: Response): void {
  res.status(501).json({ error: 'Bulk business CSV upload is not available on the new backend yet.' });
}
