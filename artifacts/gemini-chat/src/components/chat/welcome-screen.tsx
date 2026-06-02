import { motion } from "framer-motion";
import { Sparkles, MessageSquarePlus, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";

export function WelcomeScreen({ onNewChat }: { onNewChat: () => void }) {
  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, filter: "blur(10px)" }}
        animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="max-w-md w-full text-center flex flex-col items-center"
      >
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20 flex items-center justify-center mb-8 shadow-lg shadow-primary/5">
          <Sparkles className="w-8 h-8 text-primary" />
        </div>
        
        <h1 className="text-3xl font-semibold tracking-tight mb-3 text-foreground">
          Welcome to Gemini Chat
        </h1>
        <p className="text-muted-foreground mb-8 text-lg leading-relaxed">
          A sleek, private workspace for your AI conversations. Smooth, dark, and focused.
        </p>

        <Button 
          onClick={onNewChat}
          size="lg" 
          className="rounded-full px-8 gap-2 bg-primary text-primary-foreground hover:bg-primary/90 shadow-md hover:shadow-xl hover:-translate-y-0.5 transition-all duration-300"
        >
          <MessageSquarePlus className="w-5 h-5" />
          <span className="font-medium">Start a new conversation</span>
        </Button>

        <div className="mt-16 grid grid-cols-2 gap-4 w-full">
          <div className="p-4 rounded-xl border border-border/50 bg-card/50 backdrop-blur-sm text-left flex flex-col gap-2">
            <Zap className="w-5 h-5 text-muted-foreground" />
            <div className="font-medium text-sm text-foreground">Fast & Fluid</div>
            <div className="text-xs text-muted-foreground leading-relaxed">Optimistic updates and sleek transitions keep you in flow.</div>
          </div>
          <div className="p-4 rounded-xl border border-border/50 bg-card/50 backdrop-blur-sm text-left flex flex-col gap-2">
            <Sparkles className="w-5 h-5 text-muted-foreground" />
            <div className="font-medium text-sm text-foreground">Multi-Model</div>
            <div className="text-xs text-muted-foreground leading-relaxed">Seamlessly switch between Gemini Pro and Vision models.</div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
