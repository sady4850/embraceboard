import { Router } from 'express';
import listElementsRouter from './list-elements';

const router = Router();

// Mount internal API routes
router.use(listElementsRouter);

export default router;
