import { Agent, run } from '@openai/agents'
import { track } from '@vercel/analytics/server'
import { NextRequest } from 'next/server'
import { recordedFlightYear } from '@/lib/flight-data'
import { getPoppaElfTools } from '@/lib/poppa-elf-tools'
import { poppaElfInstructions } from '@/lib/poppa-elf/instructions'

// One Poppa Elf agent per flight year, so he moves to this year's flight as soon as it ends
// Note: Model is configured via environment or SDK defaults
const agentsByYear = new Map<number, Agent>()

function poppaElfAgentFor(year: number) {
  let agent = agentsByYear.get(year)
  if (!agent) {
    agent = new Agent({
      name: 'Poppa Elf',
      instructions: poppaElfInstructions(year),
      tools: getPoppaElfTools(year),
    })
    agentsByYear.set(year, agent)
  }
  return agent
}

export async function POST(req: NextRequest) {
  try {
    const { messages } = await req.json()
    const poppaElfAgent = poppaElfAgentFor(recordedFlightYear())

    if (!messages || !Array.isArray(messages)) {
      return new Response('Invalid request: messages array required', { status: 400 })
    }

    // Check for API key
    if (!process.env.OPENAI_API_KEY) {
      return new Response('OpenAI API key not configured', { status: 500 })
    }

    // Get the last user message
    const lastUserMessage = messages.filter((msg: { role: string }) => msg.role === 'user').pop()
    if (!lastUserMessage) {
      return new Response('No user message found', { status: 400 })
    }

    // Build conversation context from previous messages
    // Limit to last 5 messages to avoid token limit issues
    const recentMessages = messages.slice(-6) // Last 5 + current message
    const conversationContext = recentMessages
      .slice(0, -1) // Exclude the last message (current user message)
      .map((msg: { role: string; content: string }) => {
        if (msg.role === 'user') {
          return `User: ${msg.content}`
        } else if (msg.role === 'assistant') {
          return `Poppa Elf: ${msg.content}`
        }
        return ''
      })
      .filter(Boolean)
      .join('\n\n')

    // Construct the full message with context
    const fullMessage = conversationContext
      ? `${conversationContext}\n\nUser: ${lastUserMessage.content}`
      : lastUserMessage.content

    // Log approximate token counts for debugging (rough estimate: 1 token ≈ 4 chars)
    if (process.env.NODE_ENV === 'development') {
      const messageTokens = Math.ceil(fullMessage.length / 4)
      const systemPromptTokens = Math.ceil((poppaElfAgent.instructions as string).length / 4)
      console.log('Token estimates:', {
        systemPrompt: systemPromptTokens,
        message: messageTokens,
        total: systemPromptTokens + messageTokens,
        messagesCount: messages.length
      })
    }

    // Track how many messages are sent to Poppa Elf
    await track('poppa_elf_message_sent', {
      messageLength: lastUserMessage.content.length,
      totalMessages: messages.length,
      recentContextMessages: recentMessages.length,
    })

    // Log the message and available tools
    console.log('[Poppa Elf API] Received message:', lastUserMessage.content)
    console.log('[Poppa Elf API] Available tools:', poppaElfAgent.tools.map((t: any) => t.name || t.definition?.name || 'unknown'))
    console.log('[Poppa Elf API] Running agent with message length:', fullMessage.length)

    // Run the agent
    const result = await run(poppaElfAgent, fullMessage)
    
    // Log the result
    console.log('[Poppa Elf API] Agent result:', {
      hasOutput: !!result.finalOutput,
      outputLength: result.finalOutput?.length || 0,
    })

    // Track Poppa Elf responses
    await track('poppa_elf_response_sent', {
      responseLength: result.finalOutput?.length || 0,
      hasOutput: !!result.finalOutput,
    })

    // Create a streaming response - stream word by word for better effect
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder()
        const output = result.finalOutput || ''
        
        // Split by words and spaces to preserve formatting
        const words = output.split(/(\s+)/)
        
        for (let i = 0; i < words.length; i++) {
          const word = words[i]
          controller.enqueue(encoder.encode(word))
          
          // Delay between words for streaming effect (faster for better UX)
          await new Promise(resolve => setTimeout(resolve, 15))
        }
        
        controller.close()
      },
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Transfer-Encoding': 'chunked',
      },
    })
  } catch (error) {
    console.error('Error in Poppa Elf chat API:', error)
    const errorMessage = error instanceof Error ? error.message : String(error)
    const errorStack = error instanceof Error ? error.stack : undefined
    console.error('Error details:', { errorMessage, errorStack })
    return new Response(
      JSON.stringify({ 
        error: 'Internal server error', 
        message: errorMessage,
        ...(process.env.NODE_ENV === 'development' && { stack: errorStack })
      }), 
      { 
        status: 500,
        headers: {
          'Content-Type': 'application/json',
        },
      }
    )
  }
}

