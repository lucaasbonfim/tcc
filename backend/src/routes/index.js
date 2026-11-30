import { Router } from "express";
import authRoutes from "./auth.routes.js";
import healthRoutes from "./health.routes.js";
import experimentRoutes from "../experiment/index.js";
import researchRoutes from "../research/index.js";

const router = Router();

router.use("/auth", authRoutes);
router.use("/health", healthRoutes);
router.use("/research", researchRoutes);
router.use("/experiment", experimentRoutes);

export default router;
