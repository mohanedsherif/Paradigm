import { Router } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth.middleware.js';
import { asyncHandler, data } from '../portals/shared.js';
import { createCalendarEvent, createTodo, deleteCalendarEvent, deleteTodo, listCalendarEvents, listTodos, updateCalendarEvent, updateTodo } from '../services/phase2Persistence.service.js';

const router = Router();
router.use(requireAuth);
router.get('/calendar/events', requirePermission('calendar.read'), asyncHandler(async (req, res) => data(res, await listCalendarEvents(req.user, req.query))));
router.post('/calendar/events', requirePermission('calendar.create'), asyncHandler(async (req, res) => data(res, await createCalendarEvent(req.user, req.body), 201)));
router.patch('/calendar/events/:id', requirePermission('calendar.update'), asyncHandler(async (req, res) => data(res, await updateCalendarEvent(req.user, req.params.id, req.body))));
router.delete('/calendar/events/:id', requirePermission('calendar.delete'), asyncHandler(async (req, res) => data(res, await deleteCalendarEvent(req.user, req.params.id))));
router.get('/todos', requirePermission('todos.read'), asyncHandler(async (req, res) => data(res, await listTodos(req.user, req.query))));
router.post('/todos', requirePermission('todos.create'), asyncHandler(async (req, res) => data(res, await createTodo(req.user, req.body), 201)));
router.patch('/todos/:id', requirePermission('todos.update'), asyncHandler(async (req, res) => data(res, await updateTodo(req.user, req.params.id, req.body))));
router.delete('/todos/:id', requirePermission('todos.update'), asyncHandler(async (req, res) => data(res, await deleteTodo(req.user, req.params.id))));
export default router;
