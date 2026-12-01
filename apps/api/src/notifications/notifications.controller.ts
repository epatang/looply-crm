import { Controller, Get, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ClientAccess } from '../common/client-access';

@Controller('notifications')
@UseGuards(JwtAuthGuard)
@ClientAccess()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  async list(@Request() req: any, @Query('unread') unread?: string) {
    const [items, unreadCount] = await Promise.all([
      this.notifications.list(req.user.id, unread === 'true'),
      this.notifications.unreadCount(req.user.id),
    ]);
    return { items, unreadCount };
  }

  @Get('unread-count')
  async unreadCount(@Request() req: any) {
    return { count: await this.notifications.unreadCount(req.user.id) };
  }

  @Post(':id/read')
  @Patch(':id/read')
  markRead(@Param('id') id: string, @Request() req: any) {
    return this.notifications.markRead(id, req.user.id);
  }

  @Post('read-all')
  @Patch('read-all')
  markAllRead(@Request() req: any) {
    return this.notifications.markAllRead(req.user.id);
  }
}
