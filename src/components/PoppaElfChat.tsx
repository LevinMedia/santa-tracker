'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import ReactMarkdown from 'react-markdown'
import Drawer from '@/components/Drawer'
import { CallError, CallStage, IncomingCall } from '@/components/PoppaElfCall'
import { trackPoppaElfCall } from '@/lib/analytics'
import { playSound, preloadSounds, startRinging, stopSounds } from '@/lib/poppa-elf/sounds'
import {
  GREETING_PROMPT,
  PoppaElfVoiceSession,
  isInAppBrowser,
  voiceSupported,
  type VoiceEvent,
  type VoiceFailure,
  type VoiceStatus,
  REOPEN_POPPA_ELF_KEY,
} from '@/lib/poppa-elf/voice-session'

interface Message {
  id: string
  // 'tool' lines note when Poppa Elf checked his flight records during a call
  role: 'user' | 'assistant' | 'tool'
  content: string
  timestamp: Date
}

const TOOL_DESCRIPTIONS: Record<string, string> = {
  get_stops_by_time: 'checking the flight clock...',
  calculate_statistics: 'crunching flight numbers...',
  search_stops_by_region: 'scanning the map...',
}

/** The intro lines aren't part of the conversation */
const isIntroLine = (message: Message) => message.id.startsWith('connection-') || message.id.startsWith('entered-')

interface PoppaElfChatProps {
  isOpen: boolean
  onClose: () => void
}

export default function PoppaElfChat({ isOpen, onClose }: PoppaElfChatProps) {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const messagesContainerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [hasInitialized, setHasInitialized] = useState(false)
  const [showIntro, setShowIntro] = useState(false)
  const [introStep, setIntroStep] = useState<'connecting' | 'entered' | 'greeting' | 'complete'>('connecting')
  const [connectingDots, setConnectingDots] = useState('')
  // An empty chat opens as an incoming call: accept to talk, or chat by typing
  const [showIncomingCall, setShowIncomingCall] = useState(false)
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [voiceError, setVoiceError] = useState<{ reason: VoiceFailure; message: string } | null>(null)
  const voiceRef = useRef<PoppaElfVoiceSession | null>(null)
  const callStartedAtRef = useRef<number | null>(null)
  const isVoiceActive = voiceStatus !== null && voiceStatus !== 'ended'

  const stopVoice = useCallback(() => {
    voiceRef.current?.stop()
  }, [])

  // Drawer sounds. A ref, so replies that arrive after closing stay silent.
  const isOpenRef = useRef(false)
  useEffect(() => {
    if (isOpen === isOpenRef.current) return
    isOpenRef.current = isOpen
    stopSounds()
    playSound(isOpen ? 'startup' : 'shutdown')
    // Only visitors who open the drawer download the sounds; later opens reuse them
    if (isOpen) preloadSounds()
  }, [isOpen])
  // Go quiet on unmount. Declared before the hang-up cleanup below (cleanups run in
  // order), so the call it ends doesn't play its hang-up sound on the next page.
  useEffect(
    () => () => {
      isOpenRef.current = false
      stopSounds()
    },
    []
  )

  // Ring for as long as the incoming call is on screen, once the startup sound has finished
  const isRinging = isOpen && showIncomingCall && !isVoiceActive
  useEffect(() => {
    if (isRinging) return startRinging()
  }, [isRinging])

  const playReceived = () => {
    if (isOpenRef.current) playSound('messageReceived')
  }

  // Hang up if the page goes away mid-call
  useEffect(() => stopVoice, [stopVoice])

  // Load messages from sessionStorage when chat opens, or start intro sequence
  useEffect(() => {
    if (isOpen && typeof window !== 'undefined' && !hasInitialized) {
      // Reloaded to re-ask for the mic: ring again so Accept Call brings up the browser's prompt
      let retryingCall = false
      try {
        retryingCall = sessionStorage.getItem(REOPEN_POPPA_ELF_KEY) !== null
        sessionStorage.removeItem(REOPEN_POPPA_ELF_KEY)
      } catch {
        // Storage blocked; open as usual
      }
      const savedMessages = sessionStorage.getItem('poppa-elf-messages')
      if (savedMessages) {
        try {
          const parsed = JSON.parse(savedMessages)
          if (parsed.length > 0) {
            // User has saved messages, use those
            setMessages(parsed.map((msg: Omit<Message, 'timestamp'> & { timestamp: string }) => ({
              ...msg,
              timestamp: new Date(msg.timestamp)
            })))
            setHasInitialized(true)
            if (retryingCall) setShowIncomingCall(true)
            return
          }
        } catch {
          // Invalid data, fall through to the incoming call
        }
      }
      // No saved messages - Poppa Elf calls
      setShowIncomingCall(true)
    } else if (!isOpen) {
      // Hang up the moment it closes; the rest resets once the drawer has slid away
      stopVoice()
    }
  }, [isOpen, hasInitialized, stopVoice])

  /** Reset once the drawer is fully closed, so its content doesn't change while sliding down */
  const resetAfterClose = () => {
    setHasInitialized(false)
    setShowIntro(false)
    setShowIncomingCall(false)
    setIntroStep('connecting')
    setVoiceError(null)
  }

  // Handle intro sequence
  useEffect(() => {
    if (!showIntro || !isOpen) return

    const runIntroSequence = async () => {
      // Step 1: "Establishing connection with north pole..." (1.5 seconds)
      setIntroStep('connecting')
      await new Promise(resolve => setTimeout(resolve, 1500))

      // Add connection message to chat
      const connectionMsg: Message = {
        id: `connection-${Date.now()}`,
        role: 'assistant',
        content: 'Establishing connection with north pole...',
        timestamp: new Date()
      }
      setMessages([connectionMsg])

      // Step 2: "Poppa Elf has entered the chat - Santa and his team deeply respect your privacy. Your messages to and from Poppa Elf are not visible to the creator of this site. They are saved on your phone or computer and only sent to OpenAI to translate from your language into “Elf” then back again. Clicking clear deletes your message history forever. 🫶" (0.5 seconds)
      setIntroStep('entered')
      await new Promise(resolve => setTimeout(resolve, 500))

      // Add entered message to chat
      const enteredMsg: Message = {
        id: `entered-${Date.now()}`,
        role: 'assistant',
        content:
          'Poppa Elf has entered the chat - Santa and his team deeply respect your privacy. Your messages to and from Poppa Elf are not visible to the creator of this site. They are saved on your phone or computer and only sent to OpenAI to translate from your language into “Elf” then back again. Clicking clear deletes your message history forever. 🫶',
        timestamp: new Date()
      }
      setMessages(prev => [...prev, enteredMsg])

      // Step 3: Get and stream greeting from Poppa Elf (start immediately)
      setIntroStep('greeting')
      
      // Create greeting message placeholder
      const greetingMsgId = `greeting-${Date.now()}`
      const greetingMsg: Message = {
        id: greetingMsgId,
        role: 'assistant',
        content: '',
        timestamp: new Date()
      }
      setMessages(prev => [...prev, greetingMsg])
      
      let finalGreetingContent = ''
      // Outside the try, so a stream that fails partway doesn't play the received sound twice
      let accumulatedContent = ''
      
      try {
        const response = await fetch('/api/poppa-elf/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ 
            messages: [{ 
              role: 'user', 
              content: GREETING_PROMPT 
            }] 
          }),
        })

        if (!response.ok) {
          const errorText = await response.text().catch(() => 'Unknown error')
          console.error(`Failed to get greeting: ${response.status} ${response.statusText}`, errorText)
          throw new Error(`Failed to get greeting: ${response.status} ${response.statusText}`)
        }

        // Stream the greeting and update the message in real-time
        const reader = response.body?.getReader()
        const decoder = new TextDecoder()

        if (reader) {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break

            if (value) {
              const chunk = decoder.decode(value, { stream: true })
              if (!accumulatedContent.trim() && chunk.trim()) playReceived()
              accumulatedContent += chunk
              
              // Update the greeting message in the messages array as it streams
              setMessages(prev => prev.map(msg => 
                msg.id === greetingMsgId
                  ? { ...msg, content: accumulatedContent }
                  : msg
              ))
            }
          }
          reader.releaseLock()
        }
        
        finalGreetingContent = accumulatedContent || 'Well hello there! I\'m Poppa Elf, the oldest and wisest elf at the North Pole. How can I help you today?'
      } catch (error) {
        // Log error but don't show it to the user - use fallback greeting instead
        console.error('Error getting greeting:', error)
        finalGreetingContent = 'Well hello there! I\'m Poppa Elf, the oldest and wisest elf at the North Pole. How can I help you today?'
        
        if (!accumulatedContent.trim()) playReceived()
        // Update message with error fallback
        setMessages(prev => prev.map(msg => 
          msg.id === greetingMsgId
            ? { ...msg, content: finalGreetingContent }
            : msg
        ))
      }

      // Step 4: Complete intro
      setIntroStep('complete')
      setShowIntro(false)
      setHasInitialized(true)
      // Focus input after intro completes
      setTimeout(() => inputRef.current?.focus(), 100)
    }

    runIntroSequence()
  }, [showIntro, isOpen])

  // Animate connecting dots
  useEffect(() => {
    if (introStep !== 'connecting') {
      setConnectingDots('')
      return
    }

    const dots = ['.', '..', '...']
    let currentIndex = 0

    const interval = setInterval(() => {
      setConnectingDots(dots[currentIndex])
      currentIndex = (currentIndex + 1) % dots.length
    }, 500)

    return () => clearInterval(interval)
  }, [introStep])

  // Save messages to sessionStorage whenever they change
  useEffect(() => {
    if (typeof window !== 'undefined' && messages.length > 0 && hasInitialized) {
      const messagesWithTimestamps = messages.map(msg => ({
        id: msg.id,
        role: msg.role,
        content: msg.content,
        timestamp: msg.timestamp.toISOString(),
      }))
      sessionStorage.setItem('poppa-elf-messages', JSON.stringify(messagesWithTimestamps))
    }
  }, [messages, hasInitialized])

  const clearChatHistory = () => {
    stopVoice()
    // Clear sessionStorage
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('poppa-elf-messages')
    }
    // Reset to empty and ring again
    setMessages([])
    setHasInitialized(false)
    setShowIntro(false)
    setIntroStep('connecting')
    setVoiceError(null)
    setShowIncomingCall(true)
  }

  // Voice calls

  /** Adds or replaces a line, keeping a child's late transcript above Poppa Elf's reply to it */
  const upsertLine = useCallback((id: string, role: Message['role'], content: string, append = false) => {
    setMessages(prev => {
      const index = prev.findIndex(msg => msg.id === id)
      if (index !== -1) {
        const next = [...prev]
        next[index] = { ...next[index], content: append ? next[index].content + content : content }
        return next
      }
      const line: Message = { id, role, content, timestamp: new Date() }
      const last = prev[prev.length - 1]
      if (role === 'user' && last?.role === 'assistant' && last.id.startsWith('voice-assistant-')) {
        return [...prev.slice(0, -1), line, last]
      }
      return [...prev, line]
    })
  }, [])

  const handleVoiceEvent = useCallback(
    (event: VoiceEvent) => {
      switch (event.type) {
        case 'status':
          setVoiceStatus(event.status)
          if (event.status === 'ended') {
            voiceRef.current = null
            setSecondsLeft(null)
            // Closing the drawer mid-call plays the shutdown sound instead
            if (isOpenRef.current) playSound('hangUp')
            if (callStartedAtRef.current !== null) {
              trackPoppaElfCall('ended', { seconds: Math.round((Date.now() - callStartedAtRef.current) / 1000) })
              callStartedAtRef.current = null
            }
            setTimeout(() => inputRef.current?.focus(), 100)
          }
          break
        case 'userTranscript':
          if (event.text) upsertLine(`voice-user-${event.id}`, 'user', event.text)
          break
        case 'assistantDelta':
          upsertLine(`voice-assistant-${event.id}`, 'assistant', event.text, true)
          break
        case 'toolCall':
          upsertLine(
            `tool-${Date.now()}-${event.name}`,
            'tool',
            TOOL_DESCRIPTIONS[event.name] ?? 'checking the flight records...'
          )
          break
        case 'secondsLeft':
          setSecondsLeft(event.seconds)
          break
        case 'failed':
          setVoiceError({ reason: event.reason, message: event.message })
          trackPoppaElfCall('failed', { reason: event.reason })
          break
      }
    },
    [upsertLine]
  )

  /** Starts a call. Runs straight from a tap so the browser allows the mic prompt and audio. */
  const startVoice = () => {
    if (voiceRef.current || isLoading) return
    stopSounds()
    // Only when picking up Poppa Elf's ring, not when calling him from the chat
    if (showIncomingCall) playSound('startChat')
    setShowIncomingCall(false)
    setHasInitialized(true)
    setVoiceError(null)
    setVoiceStatus('connecting')
    const prior = messages
      .filter(msg => msg.role !== 'tool' && !isIntroLine(msg) && msg.content.trim())
      .map(msg => ({ role: msg.role as 'user' | 'assistant', content: msg.content }))
    const session = new PoppaElfVoiceSession(handleVoiceEvent, prior)
    voiceRef.current = session
    callStartedAtRef.current = Date.now()
    trackPoppaElfCall('accepted', { fromChat: prior.length > 0 })
    session.start()
  }

  const startChat = () => {
    stopSounds()
    playSound('startChat')
    setShowIncomingCall(false)
    // Already chatting (ringing again after a mic retry): go straight back to the conversation
    if (messages.length > 0) return
    setShowIntro(true)
    setIntroStep('connecting')
  }

  const voiceLevel = useCallback(() => voiceRef.current?.outputLevel() ?? null, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim() || isLoading || isVoiceActive) return

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: input.trim(),
      timestamp: new Date()
    }

    playSound('messageSent')
    setMessages(prev => [...prev, userMessage])
    setInput('')
    setIsLoading(true)

    // Create a placeholder message for streaming
    const assistantMessageId = `assistant-${Date.now()}`
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      timestamp: new Date()
    }
    setMessages(prev => [...prev, assistantMessage])
    // Outside the try, so a stream that fails partway doesn't play the received sound twice
    let hasStartedStreaming = false

    try {
      // Prepare messages for API (convert to format expected by API)
      // Limit to last 4 messages (2 exchanges) to avoid token limit issues
      // The backend will further limit if needed
      const recentMessages = [...messages, userMessage].filter(msg => msg.role !== 'tool').slice(-4)
      const apiMessages = recentMessages.map(msg => ({
        role: msg.role,
        content: msg.content,
      }))

      const response = await fetch('/api/poppa-elf/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ messages: apiMessages }),
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Unknown error')
        let errorMessage = 'Failed to get response from Poppa Elf'
        
        if (response.status === 429) {
          errorMessage = 'The request is too large. Please try a shorter message or wait a moment.'
        } else if (response.status === 500) {
          try {
            const errorData = JSON.parse(errorText)
            if (errorData.message?.includes('rate_limit') || errorData.message?.includes('too large')) {
              errorMessage = 'The request is too large. Please try a shorter message or wait a moment.'
            } else if (errorData.message) {
              errorMessage = `Error: ${errorData.message}`
            }
          } catch {
            // If parsing fails, use default message
          }
        }
        
        throw new Error(errorMessage)
      }

      // Handle streaming response
      if (!response.body) {
        throw new Error('No response body')
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let accumulatedContent = ''

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break

          if (value) {
            const chunk = decoder.decode(value, { stream: true })
            accumulatedContent += chunk

            // Clear loading state when first chunk arrives
            if (!hasStartedStreaming && accumulatedContent.trim().length > 0) {
              setIsLoading(false)
              hasStartedStreaming = true
              playReceived()
            }

            // Update the message with accumulated content
            setMessages(prev => prev.map(msg => 
              msg.id === assistantMessageId
                ? { ...msg, content: accumulatedContent }
                : msg
            ))
          }
        }
      } finally {
        // Ensure loading is cleared
        setIsLoading(false)
        reader.releaseLock()
        // Refocus input after response completes
        setTimeout(() => inputRef.current?.focus(), 100)
      }
    } catch (error) {
      console.error('Error sending message:', error)
      if (!hasStartedStreaming) playReceived()
      const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred. Please try again!'
      setMessages(prev => prev.map(msg => 
        msg.id === assistantMessageId
          ? { ...msg, content: `Frost my whiskers! I apologize, but ${errorMessage}` }
          : msg
      ))
      setIsLoading(false)
      // Refocus input on error
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (messagesContainerRef.current) {
      const container = messagesContainerRef.current
      container.scrollTo({
        top: container.scrollHeight,
        behavior: messages.length > 1 ? 'smooth' : 'auto'
      })
    }
  }, [messages])

  // Focus input when chat opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }, [isOpen])

  // False on the server, but the drawer only renders on the client once opened
  const canCall = voiceSupported()
  // In-app webviews (Instagram, TikTok…) usually can't use the mic; IncomingCall shows help for them instead
  const canCallFromInput = canCall && !isInAppBrowser()

  return (
    <>
      <style jsx global>{`
        @keyframes shimmer {
          0% {
            background-position: 100% 0;
          }
          100% {
            background-position: -100% 0;
          }
        }
        .pulse-roll-text {
          background: linear-gradient(to right, #33ff33 0%, #66ff66 50%, #33ff33 100%);
          background-size: 200% 100%;
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
          animation: shimmer 3s linear infinite;
        }
      `}</style>
      <Drawer
        open={isOpen}
        onClose={onClose}
        onClosed={resetAfterClose}
        title="ASK POPPA ELF"
        actions={
          <button
            type="button"
            onClick={clearChatHistory}
            className="flex items-center gap-1.5 bg-black text-[#33ff33] border border-[#33ff33] hover:bg-[#33ff33] hover:text-black transition-colors text-xs px-2 py-1 cursor-pointer"
          >
            CLEAR
          </button>
        }
      >
          {isVoiceActive && voiceStatus ? (
            <CallStage status={voiceStatus} secondsLeft={secondsLeft} getLevel={voiceLevel} onHangUp={stopVoice} />
          ) : showIncomingCall ? (
            <IncomingCall canCall={canCall} onAccept={startVoice} onChat={startChat} />
          ) : (
          <>
          {/* Messages area */}
          <div
            ref={messagesContainerRef}
            className="flex-1 overflow-y-auto min-h-0 p-4 pb-6 md:pb-4 scrollbar-thin"
          >
            <div className="flex flex-col space-y-4 w-full max-w-3xl mx-auto">
              {/* Intro sequence - only show connecting animation while connecting */}
              {showIntro && introStep === 'connecting' && (
                <div className="py-1 self-start">
                  <div className="pulse-roll-text whitespace-pre-wrap break-words" style={{ fontSize: '12px' }}>
                    Establishing connection with north pole{connectingDots}
                  </div>
                </div>
              )}

              {!showIntro && messages.length === 0 && (
                <div className="text-center text-[#66ff66]/60 text-sm mt-8">
                  <p className="mb-2">Well hello there! I&apos;m Poppa Elf, the oldest and wisest elf at the North Pole.</p>
                  <p>Ask me anything about Santa&apos;s most recent flight!</p>
                </div>
              )}

              {messages.map((message) => (
                message.role === 'tool' ? (
                  <div key={message.id} className="self-start text-[11px] text-[#33ff33]/60">
                    🔧 {message.content}
                  </div>
                ) :
                (message.role === 'assistant' && !message.content.trim() ? null : (
                <div
                  key={message.id}
                  className={`${
                    message.role === 'user'
                      ? 'bg-[#33ff33] text-black self-end'
                      : message.id?.startsWith('connection-') || message.id?.startsWith('entered-')
                      ? 'text-[#66ff66] self-start py-0.5'
                      : 'text-[#66ff66] self-start'
                  } ${message.id?.startsWith('connection-') || message.id?.startsWith('entered-') ? '' : 'p-3 rounded border border-[#33ff33]/30'} ${message.id?.startsWith('connection-') || message.id?.startsWith('entered-') ? '' : 'max-w-[80%]'} ${message.id?.startsWith('connection-') ? 'mb-2' : ''}`}
                >
                  {message.role === 'assistant' && message.content.trim().length > 0 && !message.id?.startsWith('connection-') && !message.id?.startsWith('entered-') && (
                    <div className="text-xs mb-1 opacity-70">
                      Poppa Elf
                    </div>
                  )}
                  {message.role === 'assistant' ? (
                    message.id?.startsWith('connection-') || message.id?.startsWith('entered-') ? (
                      <div className="pulse-roll-text whitespace-pre-wrap break-words" style={{ fontSize: '12px' }}>
                        {message.content}
                      </div>
                    ) : (
                      <div className="text-sm prose prose-invert prose-sm max-w-none">
                        <ReactMarkdown
                          components={{
                            p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                            strong: ({ children }) => <strong className="font-bold text-[#66ff66]">{children}</strong>,
                            em: ({ children }) => <em className="italic text-[#66ff66]/90">{children}</em>,
                            ul: ({ children }) => <ul className="list-disc list-inside mb-2 space-y-1">{children}</ul>,
                            ol: ({ children }) => <ol className="list-decimal list-inside mb-2 space-y-1">{children}</ol>,
                            li: ({ children }) => <li className="ml-2">{children}</li>,
                            h1: ({ children }) => <h1 className="text-base font-bold mb-2">{children}</h1>,
                            h2: ({ children }) => <h2 className="text-sm font-bold mb-1">{children}</h2>,
                            h3: ({ children }) => <h3 className="text-sm font-bold mb-1">{children}</h3>,
                            code: ({ children }) => <code className="bg-black/30 px-1 py-0.5 rounded text-xs font-mono">{children}</code>,
                            blockquote: ({ children }) => <blockquote className="border-l-2 border-[#66ff66]/50 pl-2 italic">{children}</blockquote>,
                          }}
                        >
                          {message.content}
                        </ReactMarkdown>
                      </div>
                    )
                  ) : (
                    <div className="text-sm whitespace-pre-wrap">{message.content}</div>
                  )}
                </div>
                ))
              ))}

              {voiceError && (
                <CallError reason={voiceError.reason} message={voiceError.message} onRetry={startVoice} />
              )}

              {isLoading && (
                <div className="p-3 self-start">
                  <div className="pulse-roll-text whitespace-pre-wrap break-words" style={{ fontSize: '12px' }}>
                    Sending your message to the north pole...
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Input area */}
          <div className="flex-shrink-0 p-3 border-t border-[#33ff33]/30 sticky bottom-0 left-0 right-0 bg-black">
            <form onSubmit={handleSubmit} className="flex gap-2 w-full max-w-3xl mx-auto">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Poppa Elf..."
                className="flex-1 bg-black border border-[#33ff33]/50 text-[#33ff33] text-base px-3 py-2 focus:outline-none focus:border-[#33ff33]"
                disabled={isLoading || showIntro}
              />
              {canCallFromInput && !input.trim() ? (
                <button
                  type="button"
                  onClick={startVoice}
                  disabled={isLoading || showIntro}
                  aria-label="Call Poppa Elf"
                  className="bg-[#33ff33] text-black border border-[#33ff33] hover:bg-black hover:text-[#33ff33] transition-colors text-xs px-4 py-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  CALL
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() || isLoading || showIntro}
                  className="bg-[#33ff33] text-black border border-[#33ff33] hover:bg-black hover:text-[#33ff33] transition-colors text-xs px-4 py-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  SEND
                </button>
              )}
            </form>
          </div>
          </>
          )}
      </Drawer>
    </>
  )
}

