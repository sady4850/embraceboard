import { Router } from 'express';
import listElementsRouter from './list-elements';
import snapshotsRouter from './snapshots';

const router = Router();

// Mount internal API routes
router.use(listElementsRouter);
router.use(snapshotsRouter);

export default router;
