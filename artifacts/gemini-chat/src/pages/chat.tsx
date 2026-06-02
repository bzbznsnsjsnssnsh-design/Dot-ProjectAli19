import { useState, useEffect } from "react";
import { useRoute, useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { PanelLeftClose, PanelLeftOpen, MessageSquarePlus, Trash2, Cookie, Youtube } from "lucide-react";
import { useListChatSessions, useNewChat, useDeleteChat, getListChatSessionsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChatArea } from "@/components/chat/chat-area";
import { WelcomeScreen } from "@/components/chat/welcome-screen";

export default function ChatPage() {
  const [match, params] = useRoute("/chat/:id");
  const chatId = match ? params.id : null;
  const [, setLocation] = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const { data: sessions = [], isLoading: isLoadingSessions } = useListChatSessions();
  const newChat = useNewChat();
  const deleteChat = useDeleteChat();
  const queryClient = useQueryClient();

  const handleNewChat = () => {
    newChat.mutate(undefined, {
      onSuccess: (chat) => {
        queryClient.invalidateQueries({ queryKey: getListChatSessionsQueryKey() });
        setLocation(`/chat/${chat.id}`);
      }
    });
  };

  const handleDeleteChat = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    deleteChat.mutate({ chatId: id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListChatSessionsQueryKey() });
        if (chatId === id) {
          setLocation("/");
        }
      }
    });
  };

  return (
    <div className="flex h-screen w-full bg-background overflow-hidden selection:bg-primary/20">
      {/* Sidebar */}
      <AnimatePresence initial={false}>
        {sidebarOpen && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 280, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="h-full border-r border-border bg-sidebar flex flex-col flex-shrink-0"
          >
            <div className="p-4 flex items-center justify-between">
              <span className="font-semibold text-sidebar-foreground px-2">Chats</span>
              <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(false)} className="text-sidebar-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent">
                <PanelLeftClose className="w-4 h-4" />
              </Button>
            </div>
            
            <div className="px-4 pb-4">
              <Button onClick={handleNewChat} disabled={newChat.isPending} className="w-full justify-start gap-2 bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent/80 border border-sidebar-border shadow-sm">
                <MessageSquarePlus className="w-4 h-4" />
                <span>New Chat</span>
              </Button>
            </div>

            <ScrollArea className="flex-1 px-2">
              <div className="space-y-1 pb-4">
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    onClick={() => setLocation(`/chat/${session.id}`)}
                    className={`group relative flex items-center justify-between px-3 py-2.5 rounded-md cursor-pointer transition-colors ${
                      chatId === session.id
                        ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                        : "text-sidebar-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground"
                    }`}
                  >
                    <div className="truncate pr-8 text-sm">{session.title || "New Chat"}</div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 w-7 h-7 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all"
                      onClick={(e) => handleDeleteChat(e, session.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
                {sessions.length === 0 && !isLoadingSessions && (
                  <div className="text-center px-4 py-8 text-sm text-sidebar-foreground/50">
                    No conversations yet
                  </div>
                )}
              </div>
            </ScrollArea>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 h-full relative">
        <header className="h-14 flex items-center justify-between px-4 absolute top-0 w-full z-10 bg-background/80 backdrop-blur-md border-b border-transparent">
          <div className="flex items-center gap-2">
            {!sidebarOpen && (
              <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(true)} className="text-muted-foreground hover:text-foreground">
                <PanelLeftOpen className="w-4 h-4" />
              </Button>
            )}
          </div>
          
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setLocation("/translator")}
              className="text-muted-foreground hover:text-foreground"
              title="مترجم الفيديو"
            >
              <Youtube className="w-4 h-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setLocation("/cookies")}
              className="text-muted-foreground hover:text-foreground"
              title="Parse Cookies"
            >
              <Cookie className="w-4 h-4" />
            </Button>
          </div>
        </header>

        <main className="flex-1 flex flex-col h-full pt-14">
          {chatId ? (
            <ChatArea chatId={chatId} />
          ) : (
            <WelcomeScreen onNewChat={handleNewChat} />
          )}
        </main>
      </div>
    </div>
  );
}
