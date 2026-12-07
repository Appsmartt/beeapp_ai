'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Shield } from 'lucide-react';
import { createCommunityPost, getSupabase, toggleMessageReaction } from '@beeapp/api-client';
import { CommunityItem, CommunityPost, ReactionType } from '@/lib/client/communities';
import { contactColor, contactInitials } from '@/lib/client/contacts';
import { useAuth } from '@/lib/auth/AuthProvider';
import CommunityPostCard from './CommunityPostCard';
import WriteBar from './WriteBar';

interface CommunityScreenProps {
  community: CommunityItem;
  onBack: () => void;
  onOpenProfile: () => void;
}

export default function CommunityScreen({
  community,
  onBack,
  onOpenProfile,
}: CommunityScreenProps) {
  const { profile } = useAuth();
  const authorName = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || 'Tú';
  const [posts, setPosts] = useState<CommunityPost[]>(community.posts);
  const feedRef = useRef<HTMLDivElement>(null);
  const latestPostId = posts[posts.length - 1]?.id;
  const reacting = useRef(new Set<string>());
  const [busyPosts, setBusyPosts] = useState(new Set<string>());
  const [reactionError, setReactionError] = useState('');
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [draft, setDraft] = useState('');
  const publishing = useRef(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState('');

  useEffect(() => {
    const feed = feedRef.current;
    if (feed && latestPostId) feed.scrollTop = feed.scrollHeight;
  }, [latestPostId]);

  useEffect(() => {
    const userId = profile?.id;
    if (!userId) return;
    let active = true;
    setLoadingPosts(true);
    setLoadError('');
    const loadPosts = async () => {
      try {
        const { data, error } = await getSupabase().from('messages')
          .select('id, sender_id, body, created_at, message_reactions(user_id, reaction_type)')
          .eq('conversation_id', community.id)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .returns<Array<{
            id: string;
            sender_id: string | null;
            body: string | null;
            created_at: string;
            message_reactions: Array<{ user_id: string; reaction_type: string }>;
          }>>();
        if (error) throw error;
        if (!active) return;
        setPosts(data.slice().reverse().map((row) => {
          const reactions = { like: 0, love: 0, laugh: 0 };
          const myReactions: ReactionType[] = [];
          for (const { user_id, reaction_type } of row.message_reactions) {
            if (reaction_type !== 'like' && reaction_type !== 'love' && reaction_type !== 'laugh') continue;
            reactions[reaction_type] += 1;
            if (user_id === userId) myReactions.push(reaction_type);
          }
          const authorId = row.sender_id ?? '';
          const name = authorId === userId
            ? authorName
            : community.members.find((member) => member.id === authorId)?.name || 'Miembro';
          return {
            id: row.id, authorId, authorName: name, authorInitials: contactInitials(name),
            authorColor: contactColor(authorId), text: row.body ?? '',
            timestamp: new Date(row.created_at).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }),
            reactions, myReactions,
          };
        }));
      } catch {
        if (active) setLoadError('No fue posible cargar las publicaciones.');
      } finally {
        if (active) setLoadingPosts(false);
      }
    };
    void loadPosts();
    return () => { active = false; };
  }, [authorName, community.id, community.members, loadAttempt, profile?.id]);

  const isAdmin = community.isAdmin;

  const toggleReaction = async (postId: string, type: ReactionType) => {
    if (reacting.current.has(postId)) return;
    reacting.current.add(postId);
    setBusyPosts(new Set(reacting.current));
    setReactionError('');
    try {
      const { active } = await toggleMessageReaction(postId, type);
      setPosts((list) => list.map((post) => {
        if (post.id !== postId) return post;
        const reactions = { ...post.reactions };
        for (const previous of post.myReactions) {
          reactions[previous] = Math.max(0, reactions[previous] - 1);
        }
        if (active) reactions[type] += 1;
        return { ...post, reactions, myReactions: active ? [type] : [] };
      }));
    } catch {
      setReactionError('No fue posible actualizar la reacción. Intenta de nuevo.');
    } finally {
      reacting.current.delete(postId);
      setBusyPosts(new Set(reacting.current));
    }
  };

  const handlePublish = async (text: string) => {
    const body = text.trim();
    if (!body || publishing.current || loadingPosts) return;
    publishing.current = true;
    setIsPublishing(true);
    setPublishError('');
    try {
      const saved = await createCommunityPost(community.id, body);
      const newPost: CommunityPost = {
        id: saved.id,
        authorId: saved.author_id,
        authorName,
        authorInitials: contactInitials(authorName),
        authorColor: contactColor(saved.author_id),
        text: saved.body,
        timestamp: 'Ahora',
        reactions: { like: 0, love: 0, laugh: 0 },
        myReactions: [],
      };
      setPosts((current) => [...current.filter((post) => post.id !== saved.id), newPost]);
      setDraft('');
    } catch {
      setPublishError('No fue posible guardar la publicación. Intenta de nuevo.');
    } finally {
      publishing.current = false;
      setIsPublishing(false);
    }
  };

  const handleSendVoiceNote = () => undefined;

  const handleSendAttachment = () => undefined;

  return (
    <div className="relative grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-neutral-50 select-none">
      {/* Top Header without Phone/Video call buttons */}
      <div className="z-20 flex shrink-0 items-center gap-2 border-b border-neutral-200 bg-white px-3 py-2.5">
        <button
          type="button"
          onClick={onBack}
          className="p-1 rounded-lg text-neutral-700 hover:bg-neutral-100"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>

        <div
          onClick={onOpenProfile}
          className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer"
        >
          <div
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold leading-none text-brand-primary ring-1 ring-inset ring-brand-primary/10"
            style={{ backgroundColor: community.color }}
          >
            {community.initials}
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-sm text-neutral-900 truncate leading-tight">
              {community.name}
            </h1>
            <p className="text-[11px] text-neutral-500 truncate font-normal leading-tight">
              {community.members?.length || community.membersCount}{' '}
              {community.membersCount === 1 ? 'miembro' : 'miembros'}
            </p>
          </div>
        </div>
      </div>

      {/* Feed area */}
      <div ref={feedRef} className="min-h-0 overflow-y-auto overscroll-contain p-4 pb-3">
        {reactionError && <p role="alert" className="mb-2 text-sm text-red-700">{reactionError}</p>}
        {loadError && (
          <p role="alert" className="mb-2 text-sm text-red-700">
            {loadError}{' '}
            <button type="button" disabled={isPublishing} onClick={() => setLoadAttempt((attempt) => attempt + 1)} className="underline">
              Reintentar
            </button>
          </p>
        )}
        {posts.length === 0 && !loadError ? (
          <p className="text-xs text-neutral-500 text-center py-12 font-normal">
            {loadingPosts ? 'Cargando publicaciones…' : 'Todavía no hay publicaciones en esta comunidad.'}
          </p>
        ) : (
          posts.map((post) => (
            <CommunityPostCard
              key={post.id}
              post={post}
              reactionPending={loadingPosts || busyPosts.has(post.id)}
              onToggleReaction={(type) => void toggleReaction(post.id, type)}
            />
          ))
        )}
      </div>

      {/* Bottom bar: Admin WriteBar vs Member notice */}
      <div className="z-20 border-t border-neutral-200 bg-white">
        {publishError && <p role="alert" className="px-4 pt-2 text-sm text-red-700">{publishError}</p>}
        {isAdmin ? (
          <WriteBar
            onSendMessage={(text) => void handlePublish(text)}
            value={draft}
            onChangeText={setDraft}
            clearOnSend={false}
            placeholder="Escribe una publicación…"
            disabled={loadingPosts || isPublishing}
            onSendVoiceNote={handleSendVoiceNote}
            onSendAttachment={handleSendAttachment}
            variant="assistant"
          />
        ) : (
          <div className="py-3 bg-white border-t border-neutral-200 text-center text-xs text-neutral-500 font-normal flex items-center justify-center gap-1.5">
            <Shield className="w-4 h-4 text-neutral-400" />
            <span>Solo el administrador puede publicar</span>
          </div>
        )}
      </div>
    </div>
  );
}
