# Manus-Like Autonomous Agent UI (JT7 Edition)

This is a complete frontend implementation of an autonomous agent interface, inspired by tools like Manus and Cursor. It is built to visualize the workflows of a Model Context Protocol (MCP) compatible agent.

## Features Included

-   **Code Editor**: Integrated Monaco Editor (VS Code's editor) for multi-file workspace viewing and editing.
-   **Terminal Simulator**: A visual terminal to display agent command executions safely.
-   **MCP Server Protocol View**: A sidebar to visualize connected integrations and protocols (File System, GitHub, Stripe, etc).
-   **Agent Skills Registry**: Toggles to configure what the agent is capable of doing (Semantic Search, Terminal access, etc).
-   **Gemini AI Engine**: Fully integrated with the `@google/genai` SDK using streaming responses.
-   **Responsive Design**: Desktop-first complex layout that correctly folds into a tabbed interface on mobile devices.

## Requirements & Tech Stack

This project uses modern web development tools:

-   **React 18+**
-   **Vite** (Build Tool & Dev Server)
-   **Tailwind CSS** (Styling)
-   **Lucide React** (Icons)
-   **Monaco Editor** (`@monaco-editor/react`)
-   **Google Gen AI SDK** (`@google/genai`)
-   **React Markdown** (For rendering bot messages and code blocks)

## Getting Started

1.  **Install Dependencies**
    \`\`\`bash
    npm install
    \`\`\`

2.  **Environment Variables**
    You must create a \`.env\` file in the root of the project with your Gemini API key:
    \`\`\`env
    GEMINI_API_KEY=your_api_key_here
    \`\`\`

3.  **Run Development Server**
    \`\`\`bash
    npm run dev
    \`\`\`
    The application will be available at \`http://localhost:3000\`.

## Export to GitHub

To upload this exact project to your own Github account:
1. In the AI Studio IDE, look for the **Settings** or **Project Menu** (often a gear icon or a menu in the corner).
2. Click **Export to GitHub** or **Download as ZIP**.
3. If you choose ZIP, extract it on your computer and push it to your GitHub repository normally using \`git push\`.

## Architecture Note

This UI uses a simulation layer for the Terminal. In a real-world deployed app, the agent's actual "writes" to the OS terminal would require a full-stack Node.js server (e.g., using Express) to execute shell commands. In this React prototype, agent logic works on the browser memory (editing the files in the state) and mimics execution visually.
