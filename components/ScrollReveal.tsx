"use client";

import { useEffect } from "react";

const revealGroups = [
  ".section-label",
  ".section-title",
  ".about-text",
  ".stat-card",
  ".timeline-item",
  ".edu-card",
  ".skill-category",
  ".showcase-progress",
  ".showcase-item",
].join(",");

const footerGroups = [".footer-cta", ".footer-brand", ".footer-col"].join(",");

export default function ScrollReveal() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    let cleanup = () => {};
    let isMounted = true;

    const setupAnimations = async () => {
      const [{ gsap }, { ScrollTrigger }] = await Promise.all([
        import("gsap"),
        import("gsap/ScrollTrigger"),
      ]);

      if (!isMounted) {
        return;
      }

      gsap.registerPlugin(ScrollTrigger);

      const ctx = gsap.context(() => {
        gsap.defaults({
          ease: "power2.out",
        });

        const sections = Array.from(
          document.querySelectorAll<HTMLElement>("main > section:not(#hero)"),
        );

        sections.forEach((section) => {
          const sectionHead = Array.from(
            section.querySelectorAll<HTMLElement>(
              ".section-label, .section-title",
            ),
          );
          const sectionContent = Array.from(
            section.querySelectorAll<HTMLElement>(revealGroups),
          ).filter((element) => !sectionHead.includes(element));

          const timeline = gsap.timeline({
            scrollTrigger: {
              trigger: section,
              start: "top 94%",
              end: "top 54%",
              scrub: 0.85,
            },
          });

          if (sectionHead.length) {
            timeline.fromTo(
              sectionHead,
              {
                autoAlpha: 0.25,
                filter: "blur(8px)",
                y: 34,
              },
              {
                autoAlpha: 1,
                clearProps: "opacity,visibility,transform,filter",
                duration: 0.9,
                filter: "blur(0px)",
                immediateRender: false,
                stagger: 0.08,
                y: 0,
              },
            );
          }

          if (sectionContent.length) {
            timeline.fromTo(
              sectionContent,
              {
                autoAlpha: 0.18,
                filter: "blur(10px)",
                scale: 0.985,
                y: 46,
              },
              {
                autoAlpha: 1,
                clearProps: "opacity,visibility,transform,filter",
                duration: 1,
                filter: "blur(0px)",
                immediateRender: false,
                scale: 1,
                stagger: {
                  amount: Math.min(0.45, sectionContent.length * 0.08),
                  from: "start",
                },
                y: 0,
              },
              sectionHead.length ? "-=0.65" : 0,
            );
          }
        });

        const footer = document.querySelector<HTMLElement>("footer");
        const footerElements = footer
          ? Array.from(footer.querySelectorAll<HTMLElement>(footerGroups))
          : [];

        if (footer && footerElements.length) {
          gsap.fromTo(
            footerElements,
            {
              autoAlpha: 0.2,
              filter: "blur(8px)",
              scale: 0.99,
              y: 36,
            },
            {
              autoAlpha: 1,
              clearProps: "opacity,visibility,transform,filter",
              duration: 1,
              filter: "blur(0px)",
              immediateRender: false,
              scale: 1,
              scrollTrigger: {
                trigger: footer,
                start: "top 94%",
                end: "top 62%",
                scrub: 0.8,
              },
              stagger: 0.08,
              y: 0,
            },
          );
        }

        ScrollTrigger.refresh();
      });

      cleanup = () => {
        ctx.revert();
      };
    };

    setupAnimations();

    return () => {
      isMounted = false;
      cleanup();
    };
  }, []);

  return null;
}
