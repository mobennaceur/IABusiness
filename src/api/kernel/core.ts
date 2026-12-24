/** Ce que l'hôte fournit à l'application, et l'environnement borné à une entreprise dans lequel tourne chaque demande. */
import { BRAND } from '@shared/brand.ts';
import { inPlace, type Reader } from '@engine/reader.ts';
import type { AiGateway } from '../modules/ai/gateway.ts';
import type { BlobStore } from './blobs.ts';
import { PLATEFORME, type Db } from './db.ts';
import { AppError } from './errors.ts';
import { loadTenant, type Tenant } from './tenancy.ts';

/** Coffre des secrets de connecteurs : chiffrés avant d'entrer en base, avec une clé que la base ne connaît pas. */
export interface Vault {
  ready: boolean;
  seal(plain: string): Promise<string>;
  open(sealed: string): Promise<string>;
  /** Chiffré avec une clé qui n'est plus la clé courante. */ stale(sealed: string): boolean;
}
export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  attachments?: { name: string; type: string; bytes: Uint8Array }[];
}
export interface Mailer {
  ready: boolean;
  from: string;
  send(m: Mail): Promise<void>;
}

export interface Core {
  mode: 'serveur' | 'navigateur';
  version: string;
  /** Adresse publique de l'application, pour les liens envoyés et les retours d'authentification. */
  origin: string;
  /** Un espace de démonstration ouvert à tous est installé. */
  showcase: boolean;
  /** Installation entière : migrations et contrôles seulement. */
  root: Db;
  /** Exploitation du service, sans accès au contenu des dossiers. */
  platform: Db;
  blobs: BlobStore;
  ai: AiGateway;
  vault: Vault;
  mail: Mailer;
  /** Lecture des fichiers reçus, isolée du service quand l'hôte le permet. */
  read: Reader;
  /** Sortie réseau : remplacée par un double dans les tests. */
  net: typeof fetch;
  /** Réveille la file de travaux après une écriture. */
  kick(): void;
  /** Lit une ressource livrée avec l'application. */
  asset(name: string): Promise<Uint8Array>;
  /** Environnement d'une entreprise. */
  at(tenantId: string): Promise<Host>;
  /** À appeler quand l'état, les fonctions ou les limites d'une entreprise changent. */
  forget(tenantId?: string): void;
}
export interface Host extends Core {
  tenant: Tenant;
  /** Base bornée aux lignes de l'entreprise. */ db: Db;
  demo: boolean;
}

export const noVault: Vault = {
  ready: false,
  stale: () => false,
  async seal() {
    throw new AppError(409, 'coffre', 'Le coffre des secrets n’est pas ouvert : définissez ADJUGO_SECRET_KEY sur le serveur.');
  },
  async open() {
    throw new AppError(409, 'coffre', 'Le coffre des secrets n’est pas ouvert : définissez ADJUGO_SECRET_KEY sur le serveur.');
  },
};
export const noMail: Mailer = {
  ready: false,
  from: '',
  async send() {
    throw new AppError(409, 'courriel', 'L’envoi de courriels n’est pas configuré sur ce serveur.');
  },
};

export type CoreOptions = Omit<Core, 'platform' | 'at' | 'forget' | 'vault' | 'mail' | 'read' | 'net' | 'origin' | 'showcase'> &
  Partial<Pick<Core, 'vault' | 'mail' | 'read' | 'net' | 'origin' | 'showcase'>>;
export function createCore(o: CoreOptions): Core {
  // L'état d'une entreprise se relit toutes les cinq secondes : une suspension prend effet aussitôt sans coûter une requête par appel.
  const known = new Map<string, { at: number; tenant: Tenant }>();
  const core: Core = {
    vault: noVault,
    mail: noMail,
    read: inPlace,
    net: (...a) => fetch(...a),
    origin: BRAND.local,
    showcase: false,
    // Une option passée vide ne doit pas effacer la valeur par défaut.
    ...(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as CoreOptions),
    platform: o.root.as(PLATEFORME),
    async at(id) {
      const hit = known.get(id),
        tenant = hit && Date.now() - hit.at < 5000 ? hit.tenant : await loadTenant(core.platform, id);
      if (!tenant) throw new AppError(404, 'introuvable', 'Entreprise introuvable.');
      if (tenant !== hit?.tenant) known.set(id, { at: Date.now(), tenant });
      return { ...core, tenant, db: o.root.as({ kind: 'entreprise', tenant: id }), demo: tenant.kind === 'demonstration' };
    },
    forget(id) {
      if (id) known.delete(id);
      else known.clear();
    },
  };
  core.ai.attach(core);
  return core;
}
