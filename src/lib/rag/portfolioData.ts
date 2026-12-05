import type { SourceType } from './types';

export interface PortfolioSeedDocument {
  title: string;
  sourceType: SourceType;
  tags: string[];
  content: string;
}

/**
 * Structured portfolio documents distilled directly from the live React components
 * so the RAG assistant can answer questions immediately after syncing.
 */
export const PORTFOLIO_SEED_DOCUMENTS: PortfolioSeedDocument[] = [
  {
    title: 'Portfolio — Profile, Summary & Contact',
    sourceType: 'portfolio_sync',
    tags: ['profile', 'about', 'contact', 'education', 'ults'],
    content: `# About Muhammed Ajnas KP

## Profile & Overview
- Name: Muhammed Ajnas KP
- Current Role: Software Engineer at UL Technology Solutions Pvt Ltd (ULTS), Kozhikode, Kerala
- Experience: 4+ years designing and delivering full-stack enterprise web applications, government e-governance platforms, high-performance GIS pipelines, and autonomous AI/MCP integrations.
- Highlights: 12+ delivered projects, ~28× GIS data ingestion speedup, 15+ core technologies and tools.
- Availability: Software Engineer · Available for opportunities.

## Current Core Focus
- Driving core modules of the KINFRA Asset Management System — an enterprise e-governance platform digitizing industrial land allocation, lease deed execution, Leaflet GIS plot mapping, and reverse-proxy microservices with SuperTokens authentication and K-SWIFT SSO.
- Architecting autonomous AI / Model Context Protocol (MCP) gateways connecting AI agents with distributed microservices.
- Engineering high-performance GIS spatial validation pipelines reducing ingestion from 7+ minutes to 16 seconds (~28× speedup).

## Contact & Profiles
- Email: ajnaskp67@gmail.com
- Phone: +91-963-375-2203
- Location: Malappuram / Kozhikode, Kerala, India
- GitHub: https://github.com/ajnas67
- LinkedIn: https://linkedin.com/in/ajnas-muhammed
- Response Time: Typically responds within a few hours (or within 24 hours via the portfolio contact form).

## Education
- APJ Abdul Kalam Technological University (2016 – 2020): B.Tech in Electronics and Communication Engineering, Kerala, India, GPA: 7.0.
- GHSS Irumbuzhi (2016): Higher Secondary Education (Biology Science), Irumbuzhi, India, Percentage: 80%.`,
  },
  {
    title: 'Portfolio — Work Experience Timeline',
    sourceType: 'portfolio_sync',
    tags: ['experience', 'career', 'ults', 'akira', 'infoline'],
    content: `# Work Experience

### UL Technology Solutions Pvt Ltd (ULTS) — Software Engineer (Mar 2025 – Present)
Location: Kozhikode, Kerala
- Developed enterprise applications using React, Angular, and TypeScript for government and business workflows.
- Contributed to the KINFRA Asset Management System, covering industrial land allocation, investor applications, approval workflows, and document management.
- Integrated payment gateway workflows for application fees and installments; implemented authentication and session management using NestJS and SuperTokens.
- Contributed to a multi-tenant Consultant Management System with RBAC, onboarding, approval workflows, and dashboards.
- Integrated REST APIs and collaborated with backend teams to deliver scalable applications using Git, Docker, and Agile practices.

### Akira Software Solution — Angular Developer (Jun 2023 – Jan 2025)
Location: Thiruvananthapuram, India
- Developed Smart School Management System modules for assignments, attendance, examinations, communication, and dashboards.
- Integrated Firebase, Google Maps API, EaseBuzz, and Paytm, including real-time bus/student tracking and payment workflows.
- Mentored Angular and React developers and collaborated on REST API integration.

### Infoline Technologies — Full Stack Web Developer (Jun 2021 – Jul 2022)
Location: Manjeri, Kerala
- Developed Rental Management System using Angular, NestJS, and PostgreSQL and built token-based Ionic Capacitor applications.
- Developed REST APIs and contributed to backend performance optimization.`,
  },
  {
    title: 'Portfolio — Skills & Technical Stack',
    sourceType: 'portfolio_sync',
    tags: ['skills', 'frontend', 'backend', 'ai', 'gis', 'databases', 'security'],
    content: `# Technical Skills & Proficiencies

## Frontend Engineering
- React & Vite (92%): TanStack Query, Hooks, Leaflet GIS
- TypeScript (90%): Strict Typing, Generic Schemas
- Tailwind CSS (90%): Glassmorphism, Responsive UI
- Angular (88%): NgRx, RxJS, Angular Material
- React Native (82%): Expo SDK, Offline SQLite, Zustand

## Backend & AI Systems
- Node.js & Express (90%): REST APIs, Middleware, SSE
- NestJS (85%): API Gateways, Microservices, RBAC
- AI & MCP Gateways (85%): Model Context Protocol, JSON-RPC, Zod
- FastAPI (Python) (84%): High-speed Async APIs, Workers

## Databases & GIS Pipelines
- PostgreSQL (85%): ACID Transactions, Relational Schemas
- GIS Spatial Data (84%): GeoPandas, Pyogrio, Apache Arrow
- MongoDB (82%): Document Stores, Aggregations
- Redis (80%): Arq Background Workers, Fast Caching
- SQLite (80%): 100% Offline-First Local Storage

## Security, Auth & Cloud
- SuperTokens & Auth (86%): K-SWIFT SSO, Multi-Role RBAC, JWT
- Docker & Microservices (82%): Containerization, Nginx, Multi-Worker`,
  },
  {
    title: 'Portfolio — Featured Projects & Architecture',
    sourceType: 'portfolio_sync',
    tags: ['projects', 'kinfra', 'drishti', 'mcp', 'moneyflow', 'ferrari', 'cms', 'smartschool'],
    content: `# Featured Projects

### KINFRA AMS — Enterprise Industrial Asset Management (Mar 2025 – Present)
Category: Enterprise & E-Governance (Current Project)
- Statewide enterprise e-governance platform for KINFRA (Kerala Industrial Infrastructure Development Corporation) digitizing industrial land allotment, investor applications, approval chains, financial ledgers, installment calculators, and DOCX/PDF lease deed generation across industrial parks in Kerala.
- Engineered a NestJS API Gateway supporting government K-SWIFT SSO, SuperTokens session security and token rotation, multi-role RBAC across 5 administrative tiers, and reverse-proxy routing for 6 microservices.
- Modern React, TypeScript, and Vite frontend using TanStack Query, Tailwind CSS, and Leaflet GIS cadastral plot mapping.
- Enterprise VAPT security hardening including Anti-CSRF, Content Security Policy (CSP), and clickjacking frame guards, deployed with Docker and Kubernetes.

### IPMS Drishti — GIS Quality Control & Spatial Validation
Category: AI & GIS Pipelines
- High-performance geospatial data validation pipeline with a 13-rule automated inspection system for government cadastral surveys, cross-referencing spatial topology with administrative master data, detecting geometry overlaps, and enabling human-in-the-loop exception resolution.
- Reduced spatial data ingestion from 7+ minutes to 16 seconds (~28× speedup) for 18,000+ spatial cadastral records using Pyogrio, GeoPandas, Apache Arrow (PyArrow), Parquet caching, and distributed Redis/Arq background workers.
- Built interactive React and FastAPI interface with PostgreSQL, JWT RBAC, granular audit logging, and Dockerized multi-worker deployment behind Nginx load balancing.

### Unified AI-Powered Job Portal & MCP Gateway
Category: AI & Microservices Gateway
GitHub: https://github.com/AJNAS67/mcp-gatwway-server and https://github.com/AJNAS67/job-portal-services
- Distributed recruitment platform bridging decoupled Express.js microservices—Candidate Management (port 5001) and Job Vacancy Service (port 5002)—via a unified Model Context Protocol (MCP) Gateway Server built with Node.js and @modelcontextprotocol/sdk.
- Exposes typed, Zod-validated tools (such as get_student_data and get_job_list) over JSON-RPC 2.0 using stdio and Server-Sent Events (SSE) transports for AI hosts like Claude Desktop, Cursor, and Antigravity.
- Secured with Cloudflare Tunnel zero-trust ingress, coordinated via Concurrently, and includes composite matching patterns like match_candidate_to_jobs.

### Ferrari F8 Tributo — Cinematic 3D Automotive Experience
Category: Creative Frontend · 60 FPS Canvas
Live URL: https://porche-animated.onrender.com | GitHub: https://github.com/AJNAS67/porche-animated
- Scroll-driven automotive showroom built with React 19, TypeScript, GSAP 3 ScrollTrigger, HTML5 Canvas 2D, Web Audio API, and Vite 8.
- Implements a custom 300-frame image sequence engine with touch/drag inertia scrubbing, progressive 3-tier preloader, dynamic Retina DPR clamping (2.0 desktop / 1.5 mobile), interactive engineering hotspots (Brembo brakes, F1 S-Duct, Cockpit HMI, Active Rear Diffuser), and zero-asset procedural Web Audio V8 & twin-turbo sound synthesis.

### MoneyFlow — Smart Offline-First Personal Finance Tracker
Category: Mobile App (React Native & Expo)
GitHub: https://github.com/AJNAS67/smart-money-tracker
- Privacy-focused 100% offline-first personal finance app built with React Native (0.86), Expo (SDK 57), expo-sqlite (repository pattern), TypeScript, Zustand, NativeWind, and react-native-svg / Skia.
- Features unified net worth & multi-account tracking, Bezier trend & donut charts, budget threshold warnings (80%/100%), goal vaults, custom PIN, and biometric hardware security (Face ID / Fingerprint + SecureStore).

### Consultant Management System (CMS)
Category: Multi-Tenant SaaS · Enterprise
- Multi-tenant SaaS platform managing consultant pools, client engagement requests, automated approval chains, RBAC, and contractual documents with strict tenant data isolation.
- Tech stack: React, TypeScript, FastAPI (Python), PostgreSQL, Redis, MinIO (S3-compatible private object storage), and Docker.

### SmartSchool — School Management System
Category: EdTech Platform · Real-time
- Educational platform built with Angular, Angular Material, NestJS, Firebase, Google Maps API, EaseBuzz, and Paytm.
- Features real-time student/school bus GPS tracking, assignments, attendance, academic exams, and digital tuition fee payments.`,
  },
];
