# Classroom AI

An AI-powered interactive learning application where knowledge is organized as a dynamic, growing mindmap instead of a linear chat. Ask your AI tutor anything — it builds a structured knowledge graph as you learn, lets you drill down as deep as you want, and quizzes you to reinforce understanding.

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)
![Ollama](https://img.shields.io/badge/Ollama-Local_Default-6b46c1)
![Anthropic](https://img.shields.io/badge/Claude-Premium_Mode-orange?logo=anthropic)
![License](https://img.shields.io/badge/license-MIT-green)

---

## How It Works

Each learning session is called a **classroom**. Instead of scrolling through a long chat history, everything you learn is organized as a **knowledge graph** — a network of interconnected nodes, each a focused markdown document on one specific concept.

As you chat with the AI tutor, it automatically:
- Creates new nodes for concepts it introduces
- Links related nodes together (like wiki cross-links)
- Enriches existing nodes with deeper detail when you ask follow-up questions
- Generates quizzes so you can test your retention

You control the depth. Ask for a surface overview or push the agent to go deep — it responds by expanding the graph accordingly.

---

## Core Features

### Interactive 2D / 3D Mindmap
The knowledge graph is rendered as a physics-based force graph using [react-force-graph](https://github.com/vasturiano/react-force-graph). Switch between 2D (canvas) and 3D (WebGL) views in the toolbar. Newly created nodes glow to draw attention.

By default the map is colored by **what you know**: green (know it well), orange (getting there), red (needs work) and gray (not quizzed yet). A ring shows your score and a yellow dot marks notes due for review. Switch to **Note type** to color by type instead:

| Node Type | Color | Purpose |
|-----------|-------|---------|
| Root | Gold | The central subject of the classroom |
| Concept | Blue | A key idea or principle |
| Definition | Purple | Formal definition of a term |
| Example | Green | Concrete example or case study |
| Deep Dive | Red | Advanced exploration of a subtopic |
| Summary | Orange | Overview / recap |

### Agentic AI Tutor
The tutor supports two run modes:
- **Local mode (default): Ollama** — runs against a locally hosted model
- **Premium mode: Claude API** — runs against Anthropic models

Both modes use the same six agent tools during a single response:

| Tool | What it does |
|------|-------------|
| `create_node` | Adds a new node to the mindmap with rich markdown content |
| `update_node` | Enriches or corrects an existing node |
| `create_edge` | Links two nodes to show their relationship |
| `get_node_content` | Reads a node's full content for reference |
| `search_nodes` | Finds existing nodes to avoid duplication |
| `generate_quiz` | Creates a multiple-choice quiz for any node |

### Smart Context Management
Rather than loading the entire graph into every prompt, the agent receives only the **currently selected node** and its **immediate neighbors**. This keeps the context window focused and cost-efficient while still giving the agent full spatial awareness of the graph.

### Node Detail Panel
Click any node to open a side panel showing the full markdown content. You can:
- Read the rendered markdown (with tables, highlighted code, math, etc.)
- Edit the content inline, or delete the note
- Jump to connected notes, or follow links inside the text
- See how well you know it and when to review it
- Trigger quiz generation for that specific node

### Interactive Quizzes
Quiz generation follows your selected run mode:
- **Local mode** uses your configured Ollama quiz model
- **Premium mode** uses your configured Claude quiz model

Each quiz:
- Presents questions one at a time
- Shows instant feedback with explanations
- Saves your first try, which updates the map; trying again is practice
- Brings back ideas you got wrong last time

### Next Up
The **Next up** button lists what to do next: weak notes, notes due for review, then notes you haven't been quizzed on. Reviews are spaced further apart as you keep doing well (3 days up to 70). It can also ask the tutor to suggest a new topic.

### Chat Panel
Replies appear as they're written, with links to the notes they mention. A collapsible chat panel sits at the bottom of the screen with quick-prompt shortcuts (e.g. "Explain with examples", "Go deeper", "Quiz me"). The chat context carries the full message history so the agent always knows where the conversation left off.

As a chat grows, older messages are condensed into a **Story so far** at the top of the chat. It links to your notes: click one to open it and center the map on it. The tutor reads the same summary.

---

## Getting Started

### Prerequisites
- Node.js 20.9+ (22.22+ to run the tests)
- [Ollama](https://ollama.com/) running locally (default mode)
- Optional: an [Anthropic API key](https://console.anthropic.com/) for Premium mode

### Installation

```bash
git clone https://github.com/Cthlam/teacher-agent.git
cd teacher-agent
npm install
```

### Environment setup

```bash
cp .env.example .env
```

Edit `.env` (read by both the app and the database setup step) and set your runtime configuration:

```env
DATABASE_URL="file:./dev.db"
OLLAMA_BASE_URL="http://localhost:11434"
OLLAMA_AGENT_MODEL="qwen3:14b"
OLLAMA_QUIZ_MODEL="qwen3:14b"

# Optional premium mode
ANTHROPIC_API_KEY=sk-ant-...
CLAUDE_AGENT_MODEL="claude-sonnet-4-6"
CLAUDE_QUIZ_MODEL="claude-haiku-4-5-20251001"
```

If you're using local mode, ensure your model is pulled first, for example:

```bash
ollama pull qwen3:14b
```

### Database setup

```bash
npm run db:push
```

### Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The first time, you'll be asked to create your admin account.

The app only accepts connections from your own computer. Forgot your password? Run `npm run reset-password`.

### Updating from an earlier version

Stop the app, then:

```bash
npm install
npm run db:push   # saves a copy of your database in prisma/backups first
```

Your existing classrooms will belong to the admin account you create.

---

## Project Structure

```
src/
├── app/
│   ├── login/page.tsx               # Login, or first-time admin setup
│   ├── (app)/                       # Pages that need a login
│   │   ├── page.tsx                 # Home — list and create classrooms
│   │   └── classroom/[id]/page.tsx  # Classroom view (mindmap + chat + node panel)
│   └── api/
│       ├── auth/                    # POST setup, login, logout
│       ├── agent/route.ts           # POST /api/agent — runs local or premium agent mode
│       ├── classrooms/route.ts      # GET / POST classrooms
│       ├── classrooms/[id]/route.ts # GET / DELETE a classroom
│       ├── nodes/[id]/route.ts      # GET / PUT / DELETE a node
│       ├── nodes/[id]/quiz/route.ts # POST — generate a quiz
│       ├── quizzes/[id]/result/     # POST — save a quiz result
│       └── edges/route.ts           # DELETE an edge
├── components/
│   ├── MindMap.tsx                  # 2D/3D force graph (dynamic import, SSR off)
│   ├── NodePanel.tsx                # Right panel: markdown viewer + editor
│   ├── ChatPanel.tsx                # Bottom panel: chat interface
│   ├── NextUp.tsx                   # What to review or learn next
│   ├── Markdown.tsx                 # Text with math, code and note links
│   └── QuizModal.tsx                # Full-screen quiz overlay
├── lib/
│   ├── agent.ts                     # Agent runtime (Ollama local default + Claude premium)
│   ├── ai.ts                        # Connections to Ollama and Claude
│   ├── summary.ts                   # Condenses older chat into "Story so far"
│   ├── context-builder.ts           # Builds focused node context for each prompt
│   ├── quiz.ts                      # Creates and grades quizzes
│   ├── progress.ts                  # How well each note is known, and what's next
│   ├── auth.ts                      # Sessions and the withUser route guard
│   └── db.ts                        # Prisma client singleton
└── types/
    └── index.ts                     # Shared TypeScript types
prisma/
└── schema.prisma                    # SQLite schema (User, Session, Classroom, Node, Edge, ChatMessage, Quiz)
```

---

## Dependencies

### Runtime

| Package | Version | Purpose |
|---------|---------|---------|
| [next](https://nextjs.org/) | ^16 | React framework (App Router, Turbopack) |
| [react](https://react.dev/) | ^19 | UI library |
| [@anthropic-ai/sdk](https://github.com/anthropics/anthropic-sdk-typescript) | ^0.39 | Claude API client |
| [@prisma/client](https://www.prisma.io/) | ^6 | Type-safe SQLite ORM |
| [react-force-graph](https://github.com/vasturiano/react-force-graph) | ^1.47 | 2D/3D force-directed graph renderer |
| [three](https://threejs.org/) | ^0.188 | WebGL engine (required by react-force-graph 3D) |
| [react-markdown](https://github.com/remarkjs/react-markdown) | ^9 | Markdown rendering |
| [remark-gfm](https://github.com/remarkjs/remark-gfm) | ^4 | GitHub Flavored Markdown (tables, strikethrough) |
| [rehype-highlight](https://github.com/rehypejs/rehype-highlight) | ^7 | Syntax highlighting in code blocks |
| [remark-math](https://github.com/remarkjs/remark-math) + rehype-katex, [katex](https://katex.org/) | ^6 / ^7 / ^0.16 | Math formulas |
| [lucide-react](https://lucide.dev/) | ^0.469 | Icon set |
| [clsx](https://github.com/lukeed/clsx) | ^2 | Conditional class name utility |
| [uuid](https://github.com/uuidjs/uuid) | ^11 | Unique ID generation |

### Dev / Build

| Package | Version | Purpose |
|---------|---------|---------|
| [prisma](https://www.prisma.io/) | ^6 | Schema management + migrations |
| [typescript](https://www.typescriptlang.org/) | ^5 | Type checking |
| [tailwindcss](https://tailwindcss.com/) | ^3 | Utility-first CSS |
| [autoprefixer](https://github.com/postcss/autoprefixer) | ^10 | CSS vendor prefixing |
| [postcss](https://postcss.org/) | ^8 | CSS transformation pipeline |

---

## Available Scripts

```bash
npm run dev          # Start dev server at http://localhost:3000
npm run build        # Production build
npm run start        # Serve production build
npm test             # Run automated tests (no AI needed)
npm run reset-password # Set a new password for the admin account
npm run db:push      # Back up the database, then sync Prisma schema to SQLite (run after schema changes)
npm run db:generate  # Regenerate Prisma client types
npm run db:studio    # Open Prisma Studio (visual DB browser)
```

---

## License

MIT
