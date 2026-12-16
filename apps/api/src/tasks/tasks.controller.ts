import { Body, Controller, Delete, Get, Param, Post, Put, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { randomUUID } from 'crypto';
import { TasksService } from './tasks.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';

const uploadStorage = diskStorage({
  destination: './uploads',
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname)}`),
});

@Controller('tasks')
@UseGuards(JwtAuthGuard)
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  create(@Body() dto: CreateTaskDto & { assigneeIds?: string[] }, @Request() req: any) {
    return this.tasksService.create(dto, req.user);
  }

  @Get()
  findAll(@Query() query: any, @Request() req: any) {
    return this.tasksService.findAll(query, req.user);
  }

  @Get('my')
  findMyTasks(@Query() query: any, @Request() req: any) {
    return this.tasksService.findMyTasks(query, req.user);
  }

  @Get('categories')
  categories(@Request() req: any) {
    return this.tasksService.categories(req.user.organizationId, req.user);
  }

  @Get('assignee-options')
  assigneeOptions(@Request() req: any) {
    return this.tasksService.assigneeOptions(req.user.organizationId);
  }

  @Get('assignments')
  peerAssignments(@Request() req: any) {
    return this.tasksService.peerAssignments(req.user);
  }

  @Get('approvers')
  approverOptions(@Request() req: any) {
    return this.tasksService.approverOptions(req.user.organizationId);
  }

  @Get('dependencies/map')
  dependencyMap(@Request() req: any) {
    return this.tasksService.dependencyMap(req.user);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Request() req: any) {
    return this.tasksService.findOne(id, req.user.organizationId, req.user);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() dto: UpdateTaskDto & { assigneeIds?: string[] }, @Request() req: any) {
    return this.tasksService.update(id, dto, req.user);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req: any) {
    return this.tasksService.remove(id, req.user);
  }

  @Get(':id/dependencies')
  taskDependencies(@Param('id') id: string, @Request() req: any) {
    return this.tasksService.taskDependencies(id, req.user);
  }

  @Post(':id/dependencies')
  addDependency(@Param('id') id: string, @Body() body: { dependsOnTaskId: string; type?: string }, @Request() req: any) {
    return this.tasksService.addDependency(id, body.dependsOnTaskId, body.type, req.user);
  }

  @Delete(':id/dependencies/:dependsOnTaskId')
  removeDependency(@Param('id') id: string, @Param('dependsOnTaskId') dependsOnTaskId: string, @Request() req: any) {
    return this.tasksService.removeDependency(id, dependsOnTaskId, req.user);
  }

  // ---- Workflow actions ----

  @Post(':id/start')
  start(@Param('id') id: string, @Request() req: any) {
    return this.tasksService.start(id, req.user);
  }

  @Post(':id/submit')
  submit(@Param('id') id: string, @Body() body: { note?: string; routeTo?: 'strategist' | 'admin' }, @Request() req: any) {
    return this.tasksService.submit(id, body?.note, req.user, body?.routeTo);
  }

  @Post(':id/review')
  review(@Param('id') id: string, @Body() body: { action: 'approve' | 'changes'; feedback?: string }, @Request() req: any) {
    return this.tasksService.review(id, body.action, body.feedback, req.user);
  }

  @Post(':id/status')
  updateStatus(@Param('id') id: string, @Body('status') status: string, @Request() req: any) {
    return this.tasksService.updateStatus(id, status, req.user);
  }

  @Post(':id/creative-stage')
  setCreativeStage(@Param('id') id: string, @Body() body: { stage?: number; action?: string; note?: string }, @Request() req: any) {
    return this.tasksService.setCreativeStage(id, body, req.user);
  }

  @Post(':id/workflow-step')
  workflowStep(@Param('id') id: string, @Body() body: { action?: string; note?: string }, @Request() req: any) {
    return this.tasksService.workflowStep(id, body, req.user);
  }

  // ---- Comments / checklist / attachments ----

  @Post(':id/comments')
  addComment(@Param('id') id: string, @Body() body: { content: string }, @Request() req: any) {
    return this.tasksService.addComment(id, { content: body.content, userId: req.user.id }, req.user);
  }

  @Post(':id/checklist')
  addChecklistItem(@Param('id') id: string, @Body('title') title: string, @Request() req: any) {
    return this.tasksService.addChecklistItem(id, title, req.user);
  }

  @Put(':id/checklist/:itemId')
  toggleChecklistItem(@Param('id') id: string, @Param('itemId') itemId: string, @Body('completed') completed: boolean, @Request() req: any) {
    return this.tasksService.toggleChecklistItem(id, itemId, completed === true || String(completed) === 'true', req.user);
  }

  @Delete(':id/checklist/:itemId')
  removeChecklistItem(@Param('id') id: string, @Param('itemId') itemId: string, @Request() req: any) {
    return this.tasksService.removeChecklistItem(id, itemId, req.user);
  }

  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file', { storage: uploadStorage, limits: { fileSize: 200 * 1024 * 1024 } }))
  uploadAttachment(@Param('id') id: string, @UploadedFile() file: any, @Request() req: any) {
    return this.tasksService.addAttachment(
      id,
      { name: file.originalname, url: `/uploads/${file.filename}`, size: file.size, mimeType: file.mimetype },
      req.user,
    );
  }
}
