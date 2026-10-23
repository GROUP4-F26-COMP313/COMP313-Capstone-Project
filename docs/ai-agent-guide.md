# How to use an AI assistant on HolaThere

Disclaimer: the person who wrote the original kickstart uses Cursor because it is already on that machine. You do not need Cursor. Use GitHub Copilot or Claude. Copilot is the one to set up, because student GitHub accounts include it.

This guide assumes you have never used an AI assistant. Follow it from the top. Stop when your chosen tool answers the first task at the end.

Running the client and the API is a separate job. Use the root [README](../README.md) for install, env, database, and tests. This guide is for reading the written decisions with an assistant.

## What you are opening

The project is called HolaThere. The repository contains the specs, the contracts, and the app under `apps/`. An AI assistant is a chat window that can read those files and answer questions about them. An agent is that same chat with permission to change files and run commands.

Open `specs/specs.md` and read the status line at the top. While that line says Draft, nobody asks the assistant to write application code. Code already in `apps/` stays as it is during these chats. You only need one assistant. Pick Copilot or Claude and ignore the other section.

## 1. Put the project on your computer

Install Git, then download the repository. The commands below are for Windows. On a Mac or Linux machine, install Git from git-scm.com, open Terminal, and use the same `git clone` command.

Press the Windows key, type PowerShell, and open Windows PowerShell. You should see a line that starts with `PS`.

Install Git:

```powershell
winget install Git.Git
```

Close that window and open PowerShell again. Check the install:

```powershell
git --version
```

A version number means Git is ready. If PowerShell says `git` is not recognized, close the window, open a new one, and try again.

Go to the folder where you keep school work. This example uses Documents:

```powershell
cd $HOME\Documents
git clone https://github.com/GROUP4-F26-COMP313/COMP313-Capstone-Project
cd COMP313-Capstone-Project
```

Confirm you are in the right folder:

```powershell
dir
```

You should see folders named `specs`, `docs`, and `cursor`. This checkout also has `apps`. If `specs`, `docs`, or `cursor` is missing, you opened the wrong folder. Do not continue from a parent folder.

## 2. GitHub Copilot inside VS Code

Do this section if you are using Copilot. Skip section 3.

### Turn on the free student access

Sign in at github.com with your school GitHub account.

Open [github.com/settings/education/benefits](https://github.com/settings/education/benefits).

If the page says you are not a verified student, choose Start an application and finish it. GitHub may take a few days to approve it.

Under the free student resources, choose Learn more and follow the prompts until Copilot Student is active.

Open [github.com/settings/copilot](https://github.com/settings/copilot) and confirm Copilot is enabled.

If the site offers a paid checkout, do not enter a card. Wait and try [github.com/github-copilot/free_signup](https://github.com/github-copilot/free_signup) later. Approval and Copilot activation are separate steps.

### Install VS Code and sign in

Install Visual Studio Code.

Open VS Code. Choose File → Open Folder, and select the `COMP313-Capstone-Project` folder from the clone step.

In the status bar at the bottom, select the Copilot icon, then Use AI Features. Sign in with the same GitHub account that has Copilot Student.

If there is no Copilot icon, press Ctrl+Shift+P, type Extensions: Install Extensions, and install GitHub Copilot by GitHub. Then sign in.

Skip `/init` if VS Code suggests it. That command writes a new instruction file. The instructions for this repository are already in `cursor/skills/specs-driven-dev-skill/`, `docs/engineering-guardrails.md`, and `specs/`.

### Open a chat that only answers

Open the chat with Ctrl+Alt+I, or from the Copilot icon choose Open Chat.

At the bottom of the chat, open the mode menu and choose Ask.

Ask answers questions. Agent can edit files and run commands. Stay on Ask while `specs/specs.md` says Draft.

Attach the project files before the first question. In the chat box, type `#`, then pick each of these:

- `cursor/skills/specs-driven-dev-skill/SKILL.md`
- `docs/engineering-guardrails.md`
- `specs/specs.md`
- `specs/implementation-plan.md`
- `specs/contracts/interfaces.md`
- `specs/contracts/domain.md`
- `specs/contracts/events.md`

Paste the prompt from section 4 under those attachments.

### Copilot in the terminal

Use this only if you want the assistant in a terminal window. The VS Code steps above are enough.

Copilot CLI needs PowerShell 7. Install it, close the old window, and open the app named PowerShell 7:

```powershell
winget install Microsoft.PowerShell
winget install GitHub.Copilot
```

`winget install GitHub.Copilot` installs the terminal program. It does not install the VS Code extension.

Open PowerShell 7, go to the repository, and start it:

```powershell
cd $HOME\Documents\COMP313-Capstone-Project
copilot
```

On a Mac, the install command is `brew install --cask copilot-cli`, then `copilot` from the repository folder.

Type `/login` and finish the browser sign-in with your student GitHub account. When it asks whether you trust this folder, say yes. It should still ask before it changes a file. If it asks to edit or to run git, refuse.

Paste the prompt from section 4 as your first message.

## 3. Claude

Do this section if you are using Claude. Skip section 2. A free Claude account can read the files on the website. Claude Code, the terminal version, may ask you to pay. If a page asks for a credit card, stop and use Copilot instead.

### Claude on the website

Go to [claude.ai](https://claude.ai) and sign in.

Create a Project if you see that option. Name it HolaThere. If you do not see Projects, use a normal new chat.

In the Project, choose Set project instructions and paste the prompt from section 4, leaving the My task lines empty. Save.

Upload these seven files into the project knowledge, or attach them to the chat with the paperclip:

- `cursor/skills/specs-driven-dev-skill/SKILL.md`
- `docs/engineering-guardrails.md`
- `specs/specs.md`
- `specs/implementation-plan.md`
- `specs/contracts/interfaces.md`
- `specs/contracts/domain.md`
- `specs/contracts/events.md`

Leave the proposal documents out. `specs/specs.md` is the file that wins when two documents disagree.

Start a chat inside that Project and send the task from section 4.

### Claude Code in the terminal

Use this only if your Claude account already includes Claude Code.

In PowerShell:

```powershell
irm https://claude.ai/install.ps1 | iex
```

The window stays quiet while it downloads. Wait until it says Claude Code installed. Close PowerShell, open a new window, and check:

```powershell
claude --version
```

On a Mac or Linux machine, the install command is `curl -fsSL https://claude.ai/install.sh | bash`.

Go to the repository and start it:

```powershell
cd $HOME\Documents\COMP313-Capstone-Project
claude
```

Sign in when it asks. Paste the prompt from section 4. If it asks permission to edit a file or run a command, choose no.

## 4. The first conversation

Paste this once the files are attached. Replace the last two lines with the task if you want a different question.

```text
You are helping me with the HolaThere school project. I have not used an AI assistant before. Speak in plain language.

Before you answer, read these files and follow them:
- cursor/skills/specs-driven-dev-skill/SKILL.md
- docs/engineering-guardrails.md
- specs/specs.md
- specs/implementation-plan.md
- specs/contracts/interfaces.md
- specs/contracts/domain.md
- specs/contracts/events.md

Rules:
- specs/specs.md is Draft. Do not write application code, package files, migrations, or tests.
- Do not run git commands. I will commit and push.
- Do not invent requirements, error codes, thresholds, or product behavior.
- If something is ambiguous, stop and ask me a short question.
- Do not change draft defaults D-001 through D-012 unless I explicitly accept the change.
- If an older proposal and specs/specs.md disagree, the decision log in specs/specs.md section 3 wins.
- Do not edit any file during this chat.

My task:
Review FR-002 and FR-013 only. Tell me which fields are still draft defaults.
```

A finished answer names those two requirements and lists the open decisions. It does not include code, a new file, or a command for you to run.

## 5. The next conversation

Start a new chat for each new question. An old chat keeps answering from the earlier task.

In Copilot, set the mode to Ask again and attach the same seven files if they are not already in the box. In Claude, stay inside the HolaThere Project so the uploads and instructions are still there.

Use the same rules, and change only My task. One task is one sentence, and it names a spec id when you have one:

```text
My task:
Explain FR-004 in plain language. Do not edit any file.
```

When a person on the team changes the status line in `specs/specs.md` from Draft to Accepted, the rules change. Until you see Accepted in that file, keep using Ask, and keep refusing edits in the terminal tools.

This repository also has three Cursor agent files under `.cursor/agents/`. Leave them unused while the status line says Draft. Each one tells an agent to change application code:

- `sign-in` (`.cursor/agents/sign-in.md`) — Google sign-in and logout, FR-001
- `profile` (`.cursor/agents/profile.md`) — the signed-in learner profile, FR-002
- `contract-tester` (`.cursor/agents/contract-tester.md`) — Node test-runner tests for the sign-in and profile contracts

The kickstart path in this guide is still Copilot or Claude. You do not need those agent files for the first conversations.

## 6. If the answer looks wrong

Send this as the next message in the same chat:

```text
Stop. The spec is still Draft. Answer only from the files I gave you. Do not propose code, new files, or commands.
```

Start a fresh chat if it keeps offering to build the app. The usual cause is a chat left in Agent mode, or a chat that never received the seven files. An `apps/` directory that already contains code is not a reason to let the chat add more while the status line says Draft.

You still make the git commits yourself. The assistant can explain a requirement. It does not get to decide one, and it does not get to save that decision into the repository.
