"use client";

import { motion, useReducedMotion, useScroll, useSpring } from "framer-motion";

export default function ScrollTimeline() {
  const prefersReducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const timelineProgress = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 26,
    mass: 0.35,
  });
  const progressValue = prefersReducedMotion ? scrollYProgress : timelineProgress;

  return (
    <motion.div
      className="scroll-progress-bar"
      style={{ scaleX: progressValue }}
      aria-hidden="true"
    />
  );
}
