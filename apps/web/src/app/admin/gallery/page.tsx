'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Eye,
  EyeOff,
  FolderPlus,
  ImagePlus,
  Plus,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { GalleryCategoryDto, GalleryPhotoDto } from '@ruchiloka/shared';
import { useApp } from '@/context/AppContext';
import { api } from '@/lib/api/endpoints';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminOverlayPortal } from '@/components/admin/AdminOverlayPortal';

interface PhotoFormState {
  title: string;
  imageUrl: string;
  caption: string;
  altText: string;
  attribution: string;
  categoryIds: string[];
  categorySlug: string;
  isFeaturedOnHome: boolean;
  showInInstagramPreview: boolean;
  isPublished: boolean;
}

const EMPTY_PHOTO: PhotoFormState = {
  title: '',
  imageUrl: '',
  caption: '',
  altText: '',
  attribution: 'Ruchiloka Café',
  categoryIds: [],
  categorySlug: 'cafe-ambience',
  isFeaturedOnHome: false,
  showInInstagramPreview: false,
  isPublished: true,
};

export default function AdminGalleryManagerPage() {
  const { pushToast } = useApp();

  const [photos, setPhotos] = useState<GalleryPhotoDto[]>([]);
  const [categories, setCategories] = useState<GalleryCategoryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCategoryId, setFilterCategoryId] = useState<string>('ALL');

  // Category modal / drawer
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [renamingCatId, setRenamingCatId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [busyCat, setBusyCat] = useState(false);

  // Photo add / edit modal
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [editingPhoto, setEditingPhoto] = useState<GalleryPhotoDto | null>(null);
  const [photoForm, setPhotoForm] = useState<PhotoFormState>(EMPTY_PHOTO);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [photoList, catList] = await Promise.all([
        api.admin.listGallery(),
        api.admin.listGalleryCategories(),
      ]);
      setPhotos(photoList);
      setCategories(catList);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to load gallery studio',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setBusyCat(true);
    try {
      await api.admin.createGalleryCategory({
        name: newCatName.trim(),
        description: newCatDesc.trim() || null,
        displayOrder: categories.length + 1,
      });
      setNewCatName('');
      setNewCatDesc('');
      pushToast({ title: 'Gallery category added', tone: 'accent' });
      await loadAll();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to create category',
        tone: 'error',
      });
    } finally {
      setBusyCat(false);
    }
  };

  const handleRenameCategory = async (id: string) => {
    if (!renameText.trim()) return;
    setBusyCat(true);
    try {
      await api.admin.updateGalleryCategory(id, { name: renameText.trim() });
      setRenamingCatId(null);
      setRenameText('');
      pushToast({ title: 'Category renamed', tone: 'accent' });
      await loadAll();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Rename failed',
        tone: 'error',
      });
    } finally {
      setBusyCat(false);
    }
  };

  const handleDeleteCategory = async (cat: GalleryCategoryDto) => {
    if (
      !window.confirm(
        `Delete gallery category "${cat.name}"? Photographs themselves will NOT be deleted — they will simply be unlinked from this category.`
      )
    ) {
      return;
    }
    setBusyCat(true);
    try {
      await api.admin.deleteGalleryCategory(cat.id);
      if (filterCategoryId === cat.id) setFilterCategoryId('ALL');
      pushToast({ title: `Removed category "${cat.name}" safely`, tone: 'accent' });
      await loadAll();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Delete failed',
        tone: 'error',
      });
    } finally {
      setBusyCat(false);
    }
  };

  const openAddPhoto = () => {
    const firstCat = categories[0];
    setEditingPhoto(null);
    setPhotoForm({
      ...EMPTY_PHOTO,
      categoryIds: firstCat ? [firstCat.id] : [],
      categorySlug: firstCat?.slug || 'cafe-ambience',
    });
    setPhotoModalOpen(true);
  };

  const openEditPhoto = (photo: GalleryPhotoDto) => {
    setEditingPhoto(photo);
    const linkedIds =
      photo.categoryIds && photo.categoryIds.length > 0
        ? photo.categoryIds
        : categories.filter((c) => c.slug === photo.categorySlug).map((c) => c.id);
    setPhotoForm({
      title: photo.title,
      imageUrl: photo.imageUrl,
      caption: photo.caption || '',
      altText: photo.altText || photo.title,
      attribution: photo.attribution || 'Ruchiloka Café',
      categoryIds: linkedIds,
      categorySlug: photo.categorySlug,
      isFeaturedOnHome: photo.isFeaturedOnHome,
      showInInstagramPreview: photo.showInInstagramPreview,
      isPublished: photo.isPublished,
    });
    setPhotoModalOpen(true);
  };

  const handleImageFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadingImage(true);
    try {
      const res = await api.admin.uploadGalleryImage(file);
      setPhotoForm((prev) => ({
        ...prev,
        imageUrl: res.imageUrl,
        altText: prev.altText || prev.title || file.name.replace(/\.[^.]+$/, ''),
      }));
      pushToast({ title: 'Image uploaded cleanly', tone: 'accent' });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Image upload failed',
        tone: 'error',
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const toggleFormCategory = (cat: GalleryCategoryDto) => {
    setPhotoForm((prev) => {
      const exists = prev.categoryIds.includes(cat.id);
      const nextIds = exists
        ? prev.categoryIds.filter((id) => id !== cat.id)
        : [...prev.categoryIds, cat.id];
      const primarySlug =
        categories.find((c) => c.id === nextIds[0])?.slug || prev.categorySlug || cat.slug;
      return { ...prev, categoryIds: nextIds, categorySlug: primarySlug };
    });
  };

  const handleSavePhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoForm.imageUrl.trim()) {
      pushToast({ title: 'Please upload or provide an image URL first.', tone: 'error' });
      return;
    }
    if (photoForm.categoryIds.length === 0) {
      pushToast({ title: 'Select at least one gallery category.', tone: 'error' });
      return;
    }
    setSavingPhoto(true);
    try {
      const primaryCat = categories.find((c) => c.id === photoForm.categoryIds[0]);
      const payload = {
        title: photoForm.title.trim(),
        imageUrl: photoForm.imageUrl.trim(),
        caption: photoForm.caption.trim(),
        altText: photoForm.altText.trim() || photoForm.title.trim(),
        attribution: photoForm.attribution.trim() || 'Ruchiloka Café',
        categoryIds: photoForm.categoryIds,
        categorySlug: primaryCat?.slug || photoForm.categorySlug,
        isFeaturedOnHome: photoForm.isFeaturedOnHome,
        showInInstagramPreview: photoForm.showInInstagramPreview,
        isPublished: photoForm.isPublished,
      };
      if (editingPhoto) {
        await api.admin.updateGalleryPhoto(editingPhoto.id, payload);
        pushToast({ title: `Updated "${payload.title}"`, tone: 'accent' });
      } else {
        await api.admin.createGalleryPhoto({
          ...payload,
          displayOrder: photos.length + 1,
        });
        pushToast({ title: `Added "${payload.title}" to Gallery`, tone: 'accent' });
      }
      setPhotoModalOpen(false);
      await loadAll();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to save photo',
        tone: 'error',
      });
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleTogglePublish = async (photo: GalleryPhotoDto) => {
    try {
      await api.admin.updateGalleryPhoto(photo.id, { isPublished: !photo.isPublished });
      pushToast({
        title: photo.isPublished ? `Unpublished "${photo.title}"` : `Published "${photo.title}"`,
        tone: 'accent',
      });
      await loadAll();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Action failed', tone: 'error' });
    }
  };

  const handleDeletePhoto = async (photo: GalleryPhotoDto) => {
    if (!window.confirm(`Delete "${photo.title}" permanently from the café gallery?`)) return;
    try {
      await api.admin.deleteGalleryPhoto(photo.id);
      pushToast({ title: `Deleted "${photo.title}"`, tone: 'accent' });
      await loadAll();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Delete failed', tone: 'error' });
    }
  };

  const handleMoveOrder = async (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= photos.length) return;
    const reordered = [...photos];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(nextIdx, 0, moved);
    setPhotos(reordered);
    try {
      await api.admin.reorderGalleryPhotos(reordered.map((p) => p.id));
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Reorder failed', tone: 'error' });
      await loadAll();
    }
  };

  const displayedPhotos =
    filterCategoryId === 'ALL'
      ? photos
      : photos.filter(
          (p) =>
            p.categoryIds?.includes(filterCategoryId) ||
            categories.find((c) => c.id === filterCategoryId)?.slug === p.categorySlug
        );

  return (
    <AdminShell
      title="Gallery & Visual Categories"
      subtitle="Upload café photographs, organize them across custom categories, reorder the public wall, and control homepage highlights."
      requiredPermission="cafe.gallery.manage"
      breadcrumbs={[{ label: 'Gallery Manager' }]}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCatManagerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee hover:border-cognac"
          >
            <Tag className="h-3.5 w-3.5 text-cognac" />
            <span>Manage Categories ({categories.length})</span>
          </button>
          <button
            type="button"
            onClick={openAddPhoto}
            className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>Upload Photo</span>
          </button>
        </div>
      }
    >
      {/* Category Filter Strip */}
      <div className="rounded-3xl glass-panel p-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFilterCategoryId('ALL')}
          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            filterCategoryId === 'ALL'
              ? 'bg-dark-brown text-cream'
              : 'bg-white border border-[#DECDB6] text-coffee hover:border-cognac'
          }`}
        >
          All ({photos.length})
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setFilterCategoryId(c.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              filterCategoryId === c.id
                ? 'bg-cognac text-white'
                : 'bg-white border border-[#DECDB6] text-coffee hover:border-cognac'
            }`}
          >
            {c.name} ({c.photoCount ?? 0})
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-3xl glass-panel p-12 text-center text-sm text-coffee-muted">
          Loading gallery studio…
        </div>
      ) : displayedPhotos.length === 0 ? (
        <div className="rounded-3xl glass-panel p-12 text-center space-y-3">
          <ImagePlus className="mx-auto h-9 w-9 text-cognac" />
          <p className="font-serif text-xl text-dark-brown">No photos in this category yet</p>
          <button
            type="button"
            onClick={openAddPhoto}
            className="rounded-full bg-dark-brown px-5 py-2 text-xs font-semibold text-cream"
          >
            Upload Photo
          </button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {displayedPhotos.map((photo) => {
            const globalIdx = photos.findIndex((p) => p.id === photo.id);
            return (
              <div key={photo.id} className="rounded-3xl glass-panel overflow-hidden flex flex-col">
                <div className="relative aspect-[4/3] bg-beige-soft overflow-hidden">
                  <img
                    src={photo.imageUrl}
                    alt={photo.altText}
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                        photo.isPublished
                          ? 'bg-[#E8F2EA]/95 text-[#2B5838]'
                          : 'bg-[#FDE2DF]/95 text-[#A82419]'
                      }`}
                    >
                      {photo.isPublished ? 'Published' : 'Hidden'}
                    </span>
                    {photo.isFeaturedOnHome && (
                      <span className="rounded-full bg-dark-brown/90 text-cream px-2.5 py-0.5 text-[10px] font-semibold">
                        Home Highlight
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <h3 className="font-serif text-lg font-semibold text-dark-brown line-clamp-1">
                      {photo.title}
                    </h3>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {(photo.categories && photo.categories.length > 0
                        ? photo.categories
                        : [{ id: photo.categorySlug, name: photo.categorySlug }]
                      ).map((cat) => (
                        <span
                          key={cat.id}
                          className="rounded-full bg-[#FBF5E6] border border-[#DECDB6] px-2 py-0.5 text-[10px] font-semibold text-coffee"
                        >
                          {cat.name}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#DECDB6]/65 pt-3">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={filterCategoryId !== 'ALL' || globalIdx <= 0}
                        onClick={() => void handleMoveOrder(globalIdx, -1)}
                        title="Move earlier"
                        className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white flex items-center justify-center text-coffee hover:border-cognac disabled:opacity-40"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={filterCategoryId !== 'ALL' || globalIdx >= photos.length - 1}
                        onClick={() => void handleMoveOrder(globalIdx, 1)}
                        title="Move later"
                        className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white flex items-center justify-center text-coffee hover:border-cognac disabled:opacity-40"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleTogglePublish(photo)}
                        title={photo.isPublished ? 'Unpublish' : 'Publish'}
                        className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white flex items-center justify-center text-coffee hover:border-cognac"
                      >
                        {photo.isPublished ? (
                          <Eye className="h-3.5 w-3.5 text-[#2B5838]" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 text-coffee-muted" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditPhoto(photo)}
                        title="Edit photo"
                        className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white flex items-center justify-center text-coffee hover:border-cognac"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePhoto(photo)}
                        title="Delete photo"
                        className="h-8 w-8 rounded-full border border-[#DECDB6] bg-white flex items-center justify-center text-[#A82419] hover:border-[#A82419]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Gallery Category Manager Drawer */}
      {catManagerOpen && (
        <AdminOverlayPortal
          variant="drawer"
          onClose={() => setCatManagerOpen(false)}
          ariaLabel="Manage Gallery Categories"
        >
          <div className="flex h-full w-full max-w-md flex-col bg-[#FEFBF3] shadow-2xl border-l border-[#DECDB6]">
            <div className="shrink-0 flex items-center justify-between border-b border-[#DECDB6] px-6 py-4">
              <div>
                <h2 className="font-serif text-xl font-semibold text-dark-brown">
                  Gallery Categories
                </h2>
                <p className="text-xs text-coffee-muted">
                  Deleting a category safely unlinks it without deleting any photos.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close gallery categories drawer"
                onClick={() => setCatManagerOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#DECDB6] bg-white text-coffee hover:border-cognac"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <form onSubmit={(e) => void handleCreateCategory(e)} className="space-y-2.5 rounded-2xl border border-[#DECDB6] bg-white p-4">
                <p className="text-xs font-semibold text-dark-brown">Add New Gallery Category</p>
                <input
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g. Weekend Acoustic Nights"
                  className="w-full rounded-xl border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 text-xs text-dark-brown"
                />
                <input
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                  placeholder="Optional short description"
                  className="w-full rounded-xl border border-[#DECDB6] bg-[#FBF5E6] px-3 py-2 text-xs text-dark-brown"
                />
                <button
                  type="submit"
                  disabled={busyCat}
                  className="inline-flex items-center gap-1.5 rounded-full bg-dark-brown px-4 py-2 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-60"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>Add Category</span>
                </button>
              </form>

              <div className="space-y-2">
                {categories.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-[#DECDB6]/80 bg-white p-3.5 space-y-2"
                  >
                    {renamingCatId === c.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          className="flex-1 rounded-lg border border-[#DECDB6] bg-[#FBF5E6] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameCategory(c.id)}
                          className="rounded-full bg-dark-brown px-3 py-1 text-[11px] font-semibold text-cream"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingCatId(null)}
                          className="rounded-full border border-[#DECDB6] px-3 py-1 text-[11px] font-semibold text-coffee"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-sm text-dark-brown">{c.name}</p>
                          <p className="text-[11px] text-coffee-muted">
                            /{c.slug} · {c.photoCount ?? 0} linked photo(s)
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingCatId(c.id);
                              setRenameText(c.name);
                            }}
                            className="rounded-full border border-[#DECDB6] px-2.5 py-1 text-[11px] font-semibold text-coffee hover:border-cognac"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCategory(c)}
                            className="rounded-full border border-[#F3B7B1] px-2.5 py-1 text-[11px] font-semibold text-[#A82419] hover:bg-[#FDE2DF]"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="shrink-0 border-t border-[#DECDB6] px-6 py-4 flex justify-end">
              <button
                type="button"
                onClick={() => setCatManagerOpen(false)}
                className="rounded-full bg-dark-brown px-5 py-2 text-xs font-semibold text-cream"
              >
                Done
              </button>
            </div>
          </div>
        </AdminOverlayPortal>
      )}

      {/* Upload / Edit Photo Modal */}
      {photoModalOpen && (
        <AdminOverlayPortal
          variant="modal"
          onClose={() => setPhotoModalOpen(false)}
          ariaLabel={editingPhoto ? 'Edit Gallery Photo' : 'Upload Gallery Photo'}
        >
          <form
            onSubmit={(e) => void handleSavePhoto(e)}
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#DECDB6] bg-[#FEFBF3] p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#DECDB6]/70 pb-3">
              <h3 className="font-serif text-xl font-semibold text-dark-brown">
                {editingPhoto ? 'Edit Gallery Photo' : 'Add Photo to Gallery'}
              </h3>
              <button
                type="button"
                onClick={() => setPhotoModalOpen(false)}
                className="rounded-full p-1 text-coffee-muted hover:bg-beige"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Upload Image File</label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[#DECDB6] bg-[#FBF5E6] px-4 py-4 text-xs font-semibold text-coffee hover:border-cognac">
                <Upload className="h-4 w-4 text-cognac" />
                <span>{uploadingImage ? 'Uploading image…' : 'Choose JPG / PNG / WebP photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleImageFileChange(e.target.files?.[0])}
                />
              </label>
              {photoForm.imageUrl && (
                <div className="mt-3 overflow-hidden rounded-xl border border-[#DECDB6] bg-white max-h-48">
                  <img
                    src={photoForm.imageUrl}
                    alt="Preview"
                    className="h-44 w-full object-cover"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Photo Title *</label>
              <input
                required
                value={photoForm.title}
                onChange={(e) => setPhotoForm({ ...photoForm, title: e.target.value })}
                placeholder="Morning Filter Coffee Pour"
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Or Paste Image URL</label>
              <input
                value={photoForm.imageUrl}
                onChange={(e) => setPhotoForm({ ...photoForm, imageUrl: e.target.value })}
                placeholder="https://..."
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-coffee">
                Assign Categories (select one or more) *
              </label>
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => {
                  const selected = photoForm.categoryIds.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleFormCategory(cat)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        selected
                          ? 'bg-dark-brown text-cream'
                          : 'border border-[#DECDB6] bg-white text-coffee hover:border-cognac'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-coffee">Caption</label>
              <textarea
                rows={2}
                value={photoForm.caption}
                onChange={(e) => setPhotoForm({ ...photoForm, caption: e.target.value })}
                className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-sm text-dark-brown"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Alt Text</label>
                <input
                  value={photoForm.altText}
                  onChange={(e) => setPhotoForm({ ...photoForm, altText: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-coffee">Credit / Source</label>
                <input
                  value={photoForm.attribution}
                  onChange={(e) => setPhotoForm({ ...photoForm, attribution: e.target.value })}
                  className="w-full rounded-xl border border-[#DECDB6] bg-white px-3 py-2 text-xs text-dark-brown"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-xs font-medium text-dark-brown">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={photoForm.isPublished}
                  onChange={(e) => setPhotoForm({ ...photoForm, isPublished: e.target.checked })}
                />
                <span>Published on website</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={photoForm.isFeaturedOnHome}
                  onChange={(e) =>
                    setPhotoForm({ ...photoForm, isFeaturedOnHome: e.target.checked })
                  }
                />
                <span>Feature on Home</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#DECDB6]/70">
              <button
                type="button"
                onClick={() => setPhotoModalOpen(false)}
                className="rounded-full border border-[#DECDB6] bg-white px-4 py-2 text-xs font-semibold text-coffee"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPhoto || uploadingImage}
                className="rounded-full bg-dark-brown px-5 py-2 text-xs font-semibold text-cream hover:bg-coffee disabled:opacity-60"
              >
                {savingPhoto ? 'Saving…' : editingPhoto ? 'Save Photo' : 'Add Photo'}
              </button>
            </div>
          </form>
        </AdminOverlayPortal>
      )}
    </AdminShell>
  );
}
