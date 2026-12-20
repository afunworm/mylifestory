import { Routes } from '@angular/router';
import { adminGuard, signedIn } from './core/auth';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login.page').then(m => m.LoginPage) },
  {
    path: '',
    canActivate: [signedIn],
    loadComponent: () => import('./shell').then(m => m.Shell),
    children: [
      { path: '', loadComponent: () => import('./pages/home.page').then(m => m.HomePage) },
      { path: 'account', loadComponent: () => import('./pages/account.page').then(m => m.AccountPage) },
      { path: 'admin/settings', canActivate: [adminGuard], loadComponent: () => import('./pages/admin/settings.page').then(m => m.SettingsPage) },
    ],
  },
  { path: '**', redirectTo: '' },
];
