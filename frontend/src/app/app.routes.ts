import { Routes } from '@angular/router';
import { adminGuard, signedIn, writerGuard } from './core/auth';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login.page').then(m => m.LoginPage) },
  { path: '', pathMatch: 'full', loadComponent: () => import('./pages/reader/reader.page').then(m => m.ReaderPage) },
  { path: 'join', loadComponent: () => import('./pages/join.page').then(m => m.JoinPage) },
  { path: 'authorize', canActivate: [signedIn], loadComponent: () => import('./pages/authorize.page').then(m => m.AuthorizePage) },
  {
    path: '',
    canActivate: [signedIn],
    loadComponent: () => import('./shell').then(m => m.Shell),
    children: [
      { path: 'notes', canActivate: [writerGuard], loadComponent: () => import('./pages/notes.page').then(m => m.NotesPage) },
      { path: 'connect', canActivate: [writerGuard], loadComponent: () => import('./pages/connect.page').then(m => m.ConnectPage) },
      { path: 'people', canActivate: [adminGuard], loadComponent: () => import('./pages/admin/people.page').then(m => m.PeoplePage) },
      { path: 'account', loadComponent: () => import('./pages/account.page').then(m => m.AccountPage) },
      { path: 'admin/settings', canActivate: [adminGuard], loadComponent: () => import('./pages/admin/settings.page').then(m => m.SettingsPage) },
    ],
  },
  { path: '**', redirectTo: '' },
];
