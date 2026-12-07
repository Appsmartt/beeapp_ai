'use client';

import { ThumbsUp, Heart, Laugh } from 'lucide-react';
import { CommunityPost, ReactionType } from '@/lib/client/communities';

const REACTIONS: { type: ReactionType; icon: typeof ThumbsUp; label: string }[] = [
  { type: 'like', icon: ThumbsUp, label: 'Me gusta' },
  { type: 'love', icon: Heart, label: 'Me encanta' },
  { type: 'laugh', icon: Laugh, label: 'Me divierte' },
];

interface CommunityPostCardProps {
  post: CommunityPost;
  reactionPending: boolean;
  onToggleReaction: (type: ReactionType) => void;
}

export default function CommunityPostCard({ post, reactionPending, onToggleReaction }: CommunityPostCardProps) {
  return (
    <div className="mb-2 w-full max-w-lg rounded-xl border border-neutral-200 bg-white p-2.5">
      <div className="mb-1.5 flex items-center gap-2">
        <div
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-brand-primary"
          style={{ backgroundColor: post.authorColor }}
        >
          {post.authorInitials}
        </div>
        <div className="flex-1 min-w-0">
          <p className="truncate text-sm font-semibold leading-tight text-neutral-900">{post.authorName}</p>
          <p className="text-[11px] leading-tight text-neutral-500">{post.timestamp}</p>
        </div>
      </div>

      <p className="whitespace-pre-wrap break-words text-sm leading-snug text-neutral-900">
        {post.text}
      </p>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-neutral-100 pt-1.5">
        {REACTIONS.map(({ type, icon: Icon, label }) => {
          const isMine = post.myReactions.includes(type);
          const count = post.reactions[type] || 0;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onToggleReaction(type)}
              aria-label={label}
              aria-pressed={isMine}
              disabled={reactionPending}
              className={`flex h-7 min-w-8 items-center justify-center gap-1 rounded-lg px-2 text-xs transition-colors ${
                isMine
                  ? 'bg-brand-primary/15 text-brand-primary font-semibold'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
              }`}
              title={label}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {count > 0 && <span>{count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
