import { useState, useRef, useEffect } from "react";
import { useGetChatHistory, useSendMessage, useListModels, getGetChatHistoryQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Send, Image as ImageIcon, Loader2, Sparkles, ChevronDown, Check } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MessageBubble } from "./message-bubble";

export function ChatArea({ chatId }: { chatId: string }) {
  const [input, setInput] = useState("");
  const [selectedModel, setSelectedModel] = useState<string>("gemini-pro");
  const scrollRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const { data: history, isLoading } = useGetChatHistory(chatId, {
    query: { enabled: !!chatId, queryKey: getGetChatHistoryQueryKey(chatId) }
  });
  
  const { data: models = [] } = useListModels();
  
  useEffect(() => {
    if (models.length > 0 && !models.find(m => m.id === selectedModel)) {
      setSelectedModel(models[0].id);
    }
  }, [models, selectedModel]);

  const sendMessage = useSendMessage();

  const handleSend = () => {
    if (!input.trim() || !chatId) return;

    const content = input;
    setInput("");

    // Optimistic update
    queryClient.setQueryData(getGetChatHistoryQueryKey(chatId), (old: any) => {
      if (!old) return old;
      return {
        ...old,
        messages: [
          ...old.messages,
          { role: "user", content, timestamp: new Date().toISOString() }
        ]
      };
    });

    sendMessage.mutate({
      data: { content, chatId, model: selectedModel }
    }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetChatHistoryQueryKey(chatId) });
      },
      onError: () => {
        // Simple rollback on error (in a real app, handle more gracefully)
        queryClient.invalidateQueries({ queryKey: getGetChatHistoryQueryKey(chatId) });
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [history?.messages, sendMessage.isPending]);

  return (
    <div className="flex flex-col h-full w-full max-w-4xl mx-auto">
      <ScrollArea className="flex-1 px-4 md:px-8">
        <div ref={scrollRef} className="py-6 space-y-6 flex flex-col min-h-full h-full justify-end">
          <AnimatePresence initial={false}>
            {history?.messages?.map((msg, idx) => (
              <MessageBubble key={idx} message={msg} />
            ))}
            {sendMessage.isPending && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-4 mb-4"
              >
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20 shrink-0">
                  <Sparkles className="w-4 h-4 text-primary" />
                </div>
                <div className="bg-card border border-border rounded-2xl rounded-tl-sm px-5 py-3 shadow-sm flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-pulse" />
                  <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-pulse delay-75" />
                  <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-pulse delay-150" />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </ScrollArea>

      <div className="p-4 md:p-8 pt-0">
        <div className="relative bg-card border border-border rounded-2xl shadow-sm focus-within:ring-1 focus-within:ring-ring focus-within:border-primary/50 transition-all overflow-hidden">
          <div className="flex items-center px-4 pt-3 pb-1 gap-2">
             <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 text-xs font-medium text-muted-foreground hover:text-foreground gap-1 -ml-2">
                  {models.find(m => m.id === selectedModel)?.name || selectedModel}
                  <ChevronDown className="w-3 h-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-48 bg-popover/95 backdrop-blur-xl border-border">
                {models.map(model => (
                  <DropdownMenuItem 
                    key={model.id} 
                    onClick={() => setSelectedModel(model.id)}
                    className="flex items-center justify-between text-sm"
                  >
                    {model.name}
                    {selectedModel === model.id && <Check className="w-3 h-3 text-primary" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message Gemini..."
            className="min-h-[60px] max-h-48 resize-none border-0 focus-visible:ring-0 shadow-none px-4 py-3 bg-transparent text-foreground placeholder:text-muted-foreground"
            rows={1}
          />
          <div className="flex items-center justify-between px-4 pb-3">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" className="w-8 h-8 rounded-full text-muted-foreground hover:text-foreground">
                <ImageIcon className="w-4 h-4" />
              </Button>
            </div>
            <Button 
              size="icon" 
              className="w-8 h-8 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-transform active:scale-95 disabled:opacity-50"
              onClick={handleSend}
              disabled={!input.trim() || sendMessage.isPending}
            >
              <Send className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
        <div className="text-center mt-3 text-xs text-muted-foreground/60">
          AI can make mistakes. Consider verifying important information.
        </div>
      </div>
    </div>
  );
}
