import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ChatGateway } from '../chat/chat.gateway';
import * as webpush from 'web-push';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private vapidReady = false;

  constructor(
    private prisma: PrismaService,
    @Optional() private gateway?: ChatGateway,
  ) {}

  /** Lazily configure VAPID — push is a no-op until keys are set. */
  private ensureVapid() {
    if (this.vapidReady) return true;
    const pub = process.env.VAPID_PUBLIC_KEY?.trim();
    const priv = process.env.VAPID_PRIVATE_KEY?.trim();
    if (!pub || !priv) return false;
    try {
      webpush.setVapidDetails(
        (process.env.VAPID_SUBJECT || 'mailto:hello@epatang.com').trim(),
        pub,
        priv,
      );
      this.vapidReady = true;
      return true;
    } catch (err) {
      this.logger.warn(`VAPID setup failed: ${err}`);
      return false;
    }
  }

  /** Dispatch a Web Push payload to every registered device of a user.
   *  Expired subscriptions (404/410) are removed automatically. */
  async pushToUser(userId: string, n: { type: string; title: string; message: string; link?: string }) {
    if (!userId || !this.ensureVapid()) return;
    const subs = await this.prisma.pushSubscription.findMany({ where: { userId } });
    if (!subs.length) return;
    const payload = JSON.stringify({
      title: n.title,
      body: n.message,
      url: n.link || '/',
      tag: `looply-${n.type}`,
      type: n.type,
      sound: true,
      urgency: 'high',
    });
    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { TTL: 60 * 60 },
          );
        } catch (err: any) {
          const status = err?.statusCode;
          if (status === 404 || status === 410) {
            await this.prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
          } else {
            this.logger.warn(`push failed user=${userId} status=${status} — ${err?.message || err}`);
          }
        }
      }),
    );
  }

  async pushToUsers(userIds: string[], n: { type: string; title: string; message: string; link?: string }) {
    await Promise.allSettled([...new Set(userIds.filter(Boolean))].map((id) => this.pushToUser(id, n)));
  }

  /** Real-time push to the user's socket room (no-op when WS is down —
   *  clients also poll, so delivery is never lost). */
  private emit(userId: string, n: { type: string; title: string; message: string; link?: string }) {
    try {
      this.gateway?.server?.to(`user:${userId}`).emit('notification:new', n);
    } catch { /* socket layer optional */ }
  }

  /** Create a notification for a single user. */
  async notify(userId: string, type: string, title: string, message: string, link?: string) {
    if (!userId) return null;
    const created = await this.prisma.notification.create({
      data: { userId, type, title, message, data: link ? { link } : undefined },
    });
    this.emit(userId, { type, title, message, link });
    void this.pushToUser(userId, { type, title, message, link });
    return created;
  }

  /** Notify many users at once. `extra` is merged into the JSON data payload. */
  async notifyMany(userIds: string[], type: string, title: string, message: string, link?: string, extra?: Record<string, any>) {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (unique.length === 0) return;
    const payload = { ...(link ? { link } : {}), ...(extra ?? {}) };
    await this.prisma.notification.createMany({
      data: unique.map((userId) => ({
        userId,
        type,
        title,
        message,
        data: Object.keys(payload).length ? payload : undefined,
      })),
    });
    for (const uid of unique) {
      this.emit(uid, { type, title, message, link });
      void this.pushToUser(uid, { type, title, message, link });
    }
  }

  /** Batch "task assigned" notifications with deep-link payloads. */
  async notifyTaskAssignments(
    rows: { userId: string; taskId: string; projectId?: string; title: string; projectName?: string; dueDate?: Date | string | null }[],
  ) {
    const data = rows
      .filter((r) => r.userId)
      .map((r) => ({
        userId: r.userId,
        type: 'task_assigned',
        title: 'New Task Assigned',
        message: `${r.title}${r.projectName ? ` (${r.projectName})` : ''}${r.dueDate ? ` • Due ${new Date(r.dueDate).toLocaleDateString()}` : ''}`,
        data: { link: `/tasks/${r.taskId}`, taskId: r.taskId, ...(r.projectId ? { projectId: r.projectId } : {}) },
      }));
    if (data.length) {
      await this.prisma.notification.createMany({ data });
      for (const row of rows.filter((r) => r.userId)) {
        const msg = `${row.title}${row.projectName ? ` (${row.projectName})` : ''}${row.dueDate ? ` • Due ${new Date(row.dueDate).toLocaleDateString()}` : ''}`;
        this.emit(row.userId, {
          type: 'task_assigned',
          title: 'New Task Assigned',
          message: msg,
          link: `/tasks/${row.taskId}`,
        });
        void this.pushToUser(row.userId, { type: 'task_assigned', title: 'New Task Assigned', message: msg, link: `/tasks/${row.taskId}` });
      }
    }
  }

  /** All user ids in an org that hold any of the given role names. */
  async userIdsWithRoles(organizationId: string, roleNames: string[]) {
    const rows = await this.prisma.userRole.findMany({
      where: {
        role: { name: { in: roleNames } },
        user: { organizationId, isActive: true },
      },
      select: { userId: true },
    });
    return [...new Set(rows.map((r) => r.userId))];
  }

  /* ---------- Push subscription management ---------- */

  async subscribePush(userId: string, sub: any, userAgent?: string) {
    const endpoint = sub?.endpoint;
    const p256dh = sub?.keys?.p256dh;
    const auth = sub?.keys?.auth;
    if (!endpoint || !p256dh || !auth) return { ok: false, error: 'invalid subscription' };
    await this.prisma.pushSubscription.upsert({
      where: { endpoint },
      update: { userId, p256dh, auth, userAgent: userAgent?.slice(0, 300) },
      create: { userId, endpoint, p256dh, auth, userAgent: userAgent?.slice(0, 300) },
    });
    return { ok: true };
  }

  async unsubscribePush(userId: string, endpoint?: string) {
    if (!endpoint) return { ok: false };
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
    return { ok: true };
  }

  list(userId: string, unreadOnly = false) {
    return this.prisma.notification.findMany({
      where: { userId, ...(unreadOnly ? { read: false } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { userId, read: false } });
  }

  markRead(id: string, userId: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId },
      data: { read: true, readAt: new Date() },
    });
  }

  markAllRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true, readAt: new Date() },
    });
  }
}
