import { motion } from "framer-motion";
import { Sparkles, User } from "lucide-react";
import type { ChatMessage } from "@workspace/api-client-react";

export function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user";

  const renderContent = (text: string) => {
    // Very basic markdown parser for code blocks and bold
    const parts = text.split(/(```[\s\S]*?```|\*\*[\s\S]*?\*\*)/g);
    
    return parts.map((part, i) => {
      if (part.startsWith("```") && part.endsWith("```")) {
        const code = part.slice(3, -3).replace(/^[\w-]+\n/, ""); // Remove lang tag
        return (
          <pre key={i} className="my-3 p-4 rounded-lg bg-black/40 border border-white/5 overflow-x-auto text-sm font-mono text-gray-300">
            <code>{code.trim()}</code>
          </pre>
        );
      }
      if (part.startsWith("**") && part.endsWith("**")) {
        return <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>;
      }
      return <span key={i}>{part}</span>;
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex items-start gap-4 mb-6 ${isUser ? "flex-row-reverse" : ""}`}
    >
      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 border shadow-sm ${
        isUser 
          ? "bg-secondary border-border" 
          : "bg-primary/10 border-primary/20"
      }`}>
        {isUser ? (
          <User className="w-4 h-4 text-muted-foreground" />
        ) : (
          <Sparkles className="w-4 h-4 text-primary" />
        )}
      </div>

      <div className={`flex flex-col gap-2 max-w-[85%] ${isUser ? "items-end" : "items-start"}`}>
        <div className={`px-5 py-3.5 rounded-2xl leading-relaxed text-[15px] shadow-sm ${
          isUser 
            ? "bg-secondary text-secondary-foreground rounded-tr-sm" 
            : "bg-card border border-border text-foreground rounded-tl-sm"
        }`}>
          <div className="whitespace-pre-wrap">{renderContent(message.content)}</div>
        </div>
        
        {message.images && message.images.length > 0 && (
          <div className="flex gap-2 flex-wrap mt-2">
            {message.images.map((img, i) => (
              <div key={i} className="relative rounded-xl overflow-hidden border border-border shadow-sm group">
                <img 
                  src={img.url} 
                  alt={img.title || "Generated image"} 
                  className="w-48 h-48 object-cover transition-transform duration-500 group-hover:scale-105"
                />
                {img.title && (
                  <div className="absolute bottom-0 left-0 right-0 bg-black/60 backdrop-blur-md p-2 text-xs text-white truncate">
                    {img.title}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
